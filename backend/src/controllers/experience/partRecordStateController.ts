/**
 * A curator's verdict on a part's line the World Heritage list stopped giving
 * (ADR-0216): the withdrawn card's three answers, asked of the part's record
 * in its whole.
 *
 * - *former*: the list no longer lists the part. Written on the record's
 *   listing (`answerListings`), which then keeps the part off the map.
 * - the false alarm: the list still gives it. The record's listing is open
 *   again and its mark cleared, until the site's next run finds the line
 *   missing again.
 * - *lost*: the part is gone from the world. Written on the part's standing
 *   periods (`setPlaceStanding`), under its own lock taken after its whole's
 *   (a whole before its parts, `db/locks.ts`); taking it back says the part
 *   still stands, not that the list gives it, so the record keeps its mark and
 *   the card asks again.
 *
 * Its own file rather than another verdict inside `lifecycleController.ts`:
 * the subject is a part's record in its whole, under two locks, and the flag
 * is the opposite of the place's — *former* keeps the record's mark, which is
 * what keeps the part off the map (ADR-0026 decision 7).
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { PartRecordStateResult } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { componentRecordParamsSchema, lifecycleStateBodySchema } from '../../types/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { placeAfterRelease } from './publishContents.js';
import { placementReport } from './placementReport.js';
import { lockPlaces, type LockedExperience } from '../../db/experienceWriter.js';
import { END_NOT_KNOWN, setPlaceStanding } from '../../db/placePeriodsWriter.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { answerListings } from './membershipWriter.js';
import type { POINT_VERDICT_ACTIONS } from '@tyr/shared/curationLog';
import { MEMBERSHIPS, partRecordSql, partRecordWithdrawnSql, recordAnswererSql } from '../../db/membership.js';
import { partOfferedSql } from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import type { CheckValue } from '../../db/schema.generated.js';

/** Whether the list still gives the line, as the record's CHECK list spells it. */
type Membership = CheckValue<'source_records', 'source_membership'>;

/** The verdict as the route takes it. */
type PartRecordAnswer = z.output<typeof lifecycleStateBodySchema>;

/** One verdict on one part's line, in the curation log's words. */
type LineVerdictAction = (typeof POINT_VERDICT_ACTIONS)[number];

/** The record's two axes as a verdict reads and writes them: its listing, and whether the part is gone. */
interface Axes { source_membership: Membership; gone: boolean }

/**
 * Name each transition this call makes, so the log reads as events rather than
 * as a diff. Empty means nothing moved, which the caller distinguishes: an
 * asserted false alarm is a verdict and gets `location_missing_dismissed`.
 * Prefixed as `lifecycleController.ts`'s are not: a trail about a site must not
 * read a part's departure as the whole site's.
 */
function decidedActions(before: Axes, membership: Membership, gone: boolean): LineVerdictAction[] {
  const actions: LineVerdictAction[] = [];
  if (membership === 'former' && before.source_membership !== 'former') actions.push('location_marked_former');
  if (gone && !before.gone) actions.push('location_marked_lost');
  // One restoration however many axes it undid: two rows would read as two decisions.
  if ((membership === 'present' && before.source_membership === 'former') || (!gone && before.gone)) {
    actions.push('location_state_restored');
  }
  return actions;
}

/** The part's record as the verdict reads it, under its whole's lock and its own. */
interface PartLine {
  part: number;
  missing_since: Date | null;
  source_membership: Membership;
  /** Withdrawn by the list and not yet judged (`partRecordWithdrawnSql`). */
  withdrawn: boolean;
  /** The part is gone (`experiences.gone`): its standing periods say so. */
  gone: boolean;
}

type Refused = { status: number; error: string; [detail: string]: unknown };

/** Whether a reader is shown the part `part` (`partOfferedSql`), as the transaction sees it now. */
async function partShown(client: PoolClient, part: number): Promise<boolean> {
  const shown = await client.query<{ shown: boolean }>(
    `SELECT ${partOfferedSql('e')} AND ${placeStandsSql('e', TODAY)} AS shown FROM experiences e WHERE e.id = $1`, [part],
  );
  return shown.rows[0]?.shown === true;
}

/**
 * Why the answer cannot be taken, or null where it can: the record is no
 * longer what the card showed, or nothing moved and the line is not waiting
 * (the false alarm on a line still withdrawn is the one verdict with no
 * transition; anything else is the same verdict sent twice).
 */
function refusalOf(
  before: Axes,
  line: PartLine,
  expected: PartRecordAnswer['expected'],
  moves: { actions: string[]; membership: Membership; clearFlag: boolean },
): Refused | null {
  const where = { sourceMembership: before.source_membership, gone: before.gone };
  // Flagged as the card showed it: the record's mark, which a *former* keeps.
  if (before.source_membership !== expected.membership || before.gone !== expected.gone
    || (line.missing_since !== null) !== expected.flagged) {
    return { status: 409, error: 'Someone else answered this first. Reload to see where it stands.', ...where };
  }
  if (moves.actions.length === 0 && (!line.withdrawn || !moves.clearFlag)) {
    return { status: 409, error: 'Already answered: this place is not waiting on a decision', ...where };
  }
  // The record's listing moves only as `answersListing` says; a membership
  // asked of any other line would be logged and never written.
  if (moves.membership !== before.source_membership && !answersListing(line, moves)) {
    return { status: 409, error: 'The list still gives this place, so it cannot be marked as no longer listed', ...where };
  }
  return null;
}

/**
 * Whether the verdict answers the record's listing: *former* on a withdrawn
 * line, a false alarm on it, or *former* taken back.
 */
function answersListing(line: PartLine, next: { membership: Membership; clearFlag: boolean }): boolean {
  return line.withdrawn
    ? next.membership === 'former' || (next.clearFlag && !line.gone)
    : next.clearFlag && line.source_membership === 'former';
}

/**
 * Write the verdict: the record's listing where the answer is about the
 * listing (*former* on a withdrawn line, a false alarm on it, or *former*
 * taken back), and the part's standing where it is about the world. Taking
 * *lost* back says the part still stands, not that the list gives it: the
 * record keeps its mark.
 */
async function writeVerdict(
  client: PoolClient,
  locks: { whole: LockedExperience; part: LockedExperience },
  recordId: number,
  line: PartLine,
  next: { membership: Membership; gone: boolean; clearFlag: boolean },
  userId: number,
): Promise<void> {
  if (answersListing(line, next)) {
    const answer = next.membership === 'former' ? 'former' : 'present';
    await answerListings(client, locks.whole, [recordId], answer, { curatorId: userId, clearFlag: answer === 'present' });
  }
  if (next.gone && !line.gone) {
    await setPlaceStanding(client, locks.part, { gone: true, end: END_NOT_KNOWN }, userId);
  } else if (!next.gone && line.gone) {
    await setPlaceStanding(client, locks.part, { gone: false }, userId);
  }
}

/**
 * Record what a curator decided about a part's withdrawn line.
 * POST /api/experiences/:id/part-records/:recordId/state
 * Body: `{ membership?: 'present'|'former', gone?: boolean, note?, expected }`,
 * `expected` the record as the card showed it, compared under the lock so a
 * card drawn before someone else answered refuses rather than overwrites.
 */
export async function setPartRecordState(
  { params: { id: answererId, recordId }, body, caller }: {
    params: z.output<typeof componentRecordParamsSchema>; body: z.output<typeof lifecycleStateBodySchema>;
    caller: Express.User;
  },
): Promise<PartRecordStateResult> {
  // The record answers under the place whose card asked (`recordAnswererSql`):
  // its whole, or the part where it holds a kind of its own.
  const found = await pool.query(
    `SELECT rec.id FROM ${MEMBERSHIPS} rec
      WHERE rec.id = $1 AND ${partRecordSql('rec')} AND ${recordAnswererSql('rec')} = $2`,
    [recordId, answererId],
  );
  if (found.rows.length === 0) throw notFound('Component not found');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, answererId, 'place');
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  const outcome = await answerPartRecordStateUnderLock(recordId, answererId, caller.id, logRegionId, body);
  if (outcome.refusal) {
    const { status, ...refusal } = outcome.refusal;
    throw new Refusal(status, refusal);
  }
  return outcome.result!;
}

/**
 * The verdict itself, under the whole's lock and then the part's, and the
 * placement that may follow it: the half of `setPartRecordState` a batch
 * answer (#852) calls per open line. `answererId` is the place whose card
 * asked (`recordAnswererSql`), the whole or the part itself: the answer is
 * logged under it, and placed again from it.
 */
export async function answerPartRecordStateUnderLock(
  recordId: number,
  answererId: number,
  userId: number,
  logRegionId: number | null,
  { membership, gone, note, expected }: PartRecordAnswer,
): Promise<{ result?: PartRecordStateResult; refusal?: Refused }> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  let nextMembership: Membership;
  let nextGone: boolean;
  let partId = 0;
  let isVisible = false;
  let visibilityChanged = false;
  try {
    await client.query('BEGIN');
    const refuse = async (refusal: Refused) => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };

    const partOf = await client.query<{ part: number; whole: number }>(
      `SELECT rec.experience_id AS part, rec.whole_id AS whole FROM ${MEMBERSHIPS} rec
        WHERE rec.id = $1 AND ${partRecordSql('rec')} AND ${recordAnswererSql('rec')} = $2`,
      [recordId, answererId],
    );
    if (partOf.rows.length === 0) return await refuse({ status: 404, error: 'Component not found' });
    partId = partOf.rows[0].part;
    const wholeId = partOf.rows[0].whole;
    const locks = await lockPlaces(client, [wholeId, partId]);
    const wholeLock = locks?.get(wholeId)?.lock;
    const partLock = locks?.get(partId)?.lock;
    if (!wholeLock || !partLock) return await refuse({ status: 404, error: 'Component not found' });

    const read = await client.query<PartLine>(
      `SELECT rec.experience_id AS part, rec.missing_since, rec.source_membership,
              ${partRecordWithdrawnSql('rec')} AS withdrawn,
              part.gone
         FROM ${MEMBERSHIPS} rec JOIN experiences part ON part.id = rec.experience_id
        WHERE rec.id = $1 AND rec.whole_id = $2`,
      [recordId, wholeId],
    );
    const line = read.rows[0];
    if (!line) return await refuse({ status: 404, error: 'Component not found' });
    const before: Axes = { source_membership: line.source_membership, gone: line.gone };
    nextMembership = membership ?? before.source_membership;
    nextGone = gone ?? before.gone;

    // Back to readers only where both axes say so: the false alarm, or a
    // verdict that had hidden it taken back.
    const clearFlag = nextMembership === 'present' && !nextGone;
    const actions = decidedActions(before, nextMembership, nextGone);
    const refusal = refusalOf(before, line, expected, { actions, membership: nextMembership, clearFlag });
    if (refusal) return await refuse(refusal);
    if (actions.length === 0) actions.push('location_missing_dismissed');

    const wasVisible = await partShown(client, partId);
    await writeVerdict(client, { whole: wholeLock, part: partLock }, recordId, line,
      { membership: nextMembership, gone: nextGone, clearFlag }, userId);
    isVisible = await partShown(client, partId);
    visibilityChanged = isVisible !== wasVisible;

    for (const action of actions) {
      // Against the place that answers, the trail a curator reads, naming the part's record.
      await logCurationAct(client, {
        experienceId: answererId, curatorId: userId, action, regionId: logRegionId,
        details: {
          recordId, placeId: partId,
          membership: { old: before.source_membership, new: nextMembership },
          gone: { old: before.gone, new: nextGone },
          note: note ?? null,
        },
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  // After the commit, as every caller of placement: a part shown or hidden
  // changes what the regions of the place that answers count.
  const placementFailures = visibilityChanged
    ? await placeAfterRelease(answererId, 'A verdict on a part of experience %d changed what a reader sees')
    : [];

  return { result: {
    recordId,
    experienceId: answererId,
    sourceMembership: nextMembership,
    gone: nextGone,
    offeredToReaders: isVisible,
    ...placementReport(placementFailures),
  } };
}
