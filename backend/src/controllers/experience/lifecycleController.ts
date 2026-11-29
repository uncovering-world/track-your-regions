/**
 * Curator decisions about an experience's lifecycle.
 *
 * A sync run can observe that a source stopped listing an object, or that it
 * wants to change a field a curator has claimed. It cannot decide what either
 * means: a site absent from the list may be delisted or destroyed or simply
 * missed, and only a person can tell which. This is where that judgement is
 * recorded — see ADR-0020 for why the two axes are separate.
 *
 * The two verdicts only. Split at #526, when this file reached 1122 lines against
 * the guide's 800: the queue that *asks* the questions went to
 * `reviewQueueController.ts` (a read, no transaction, and the half that keeps
 * growing), and handing a claimed field back to the source went to
 * `acceptSourceController.ts` (a different question with a different
 * answer-holder — `curated_fields`, ADR-0021). What stayed is what a curator
 * decides about the row itself, under its lock.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { AdmissionResult, ExperienceStateResult } from '../../api/responses/curation.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { MEMBERSHIPS, membershipToAnswerSql } from '../../db/membership.js';
import type { CheckValue } from '../../db/schema.generated.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { experienceAdmissionBodySchema, idParamSchema, placeStateBodySchema } from '../../types/index.js';
import { answeredSourceId, resolveExperienceScope } from './experienceScope.js';
import { contentsReached, publishContents, placeAfterRelease } from './publishContents.js';
import { placementReport } from './placementReport.js';
import { answerAdmissionOnMembership, setListingVerdict } from './membershipWriter.js';
import { drainPairing } from '../../services/sync/mergeProposalFinder.js';
import { answerKindListingUnderLock, sourcedDay, type ListingDay } from './kindListingController.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { placeGoneUnderLock, setPlaceGone } from '../../db/placePeriodsWriter.js';
import { logCurationAct, membershipRead } from '../../db/curationLogWriter.js';
import type { CurationLogAction, CurationReasonCode } from '@tyr/shared/curationLog';

/** Whether the place's sources still list it, as the column's CHECK spells it. */
type Membership = CheckValue<'experiences', 'source_membership'>;

/** The verdicts on a place as a whole, in the curation log's words. */
type PlaceVerdictAction = Extract<CurationLogAction, 'marked_former' | 'marked_lost' | 'state_restored' | 'missing_dismissed'>;

/**
 * What a curator sends about an object's lifecycle, and the row they were
 * looking at: whether its sources still list it, and whether it is gone
 * (its standing periods, ADR-0217 decision 5).
 */
export interface StateAnswer {
  membership?: Membership;
  gone?: boolean;
  note?: string;
  /** Why the place is gone, or not (#863): required where the verdict moves whether it is. */
  reasonCode?: CurationReasonCode;
  expected: { membership: Membership; gone: boolean; flagged: boolean };
  /** One kind whose source stopped listing the place (#1264); the place as a whole where absent. */
  membershipId?: number;
  /** With a former on a kind whose list is kept outside the catalogue: the day its listing ended, null where not known. */
  listingEnded?: ListingDay | null;
}

/**
 * Why a writer under the lock could not answer, with the HTTP status the
 * single-row route sends and the payload it sends with it. A batch (#852)
 * reads the same shape and reports it per object instead.
 */
export interface AnswerRefusal {
  status: number;
  error: string;
  [detail: string]: unknown;
}

/** The refusal of a verdict that moves whether a place is gone without saying why, or none. */
function unreasonedGone(nextGone: boolean, reasonCode: CurationReasonCode | undefined): AnswerRefusal | undefined {
  if (reasonCode !== undefined) return undefined;
  return {
    status: 400,
    error: nextGone
      ? 'Recording a place as gone needs a reason, chosen under Lost'
      : 'Saying a gone place still stands needs a reason',
  };
}

/** The reason an entry keeps: the gone verdict's own; a delisting and a false alarm ask none. */
function goneVerdictReason(action: PlaceVerdictAction, reasonCode: CurationReasonCode | undefined): CurationReasonCode | undefined {
  return action === 'marked_lost' || action === 'state_restored' ? reasonCode : undefined;
}

/**
 * Record what a curator decided about an object's lifecycle.
 * POST /api/experiences/:id/state
 * Body: { membership?: 'present'|'former', gone?: boolean, note?: string,
 *         expected: { membership, gone, flagged } }
 *
 * `gone: true` is the curator's *lost*: it closes the place's standing, as
 * the curator's periods (`setPlaceGone`, ADR-0217 decision 5), and
 * `gone: false` takes it back, or says a place its run read as gone still
 * stands.
 *
 * `expected` is required — the row as the caller was looking at it. Compared
 * under the write lock; see the comment on that comparison for why nothing
 * else can tell a stale view from a deliberate correction.
 *
 * Clearing `missing_since` is part of every answer: whichever verdict the
 * curator reaches, the machine's observation has been dealt with and should
 * stop appearing in the queue. Sending `membership: 'present'` alone is the
 * "false alarm" case — the source hiccupped and the object never went anywhere.
 */
export async function setExperienceState(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof placeStateBodySchema>; caller: Express.User;
  },
): Promise<ExperienceStateResult> {
  const userId = caller.id;
  const userRole = caller.role;

  // A verdict on one kind is that kind's source's curators' to give (#1264); a
  // verdict naming no kind is the place's as a whole.
  const sourceId = await answeredSourceId(experienceId, body.membershipId, 'named');
  if (sourceId === null) {
    throw notFound('Experience not found');
  }
  const { permitted, logRegionId } = await resolveExperienceScope(userId, userRole, experienceId, sourceId);
  if (!permitted) {
    throw createError('You do not have curator permissions for this experience', 403);
  }

  // The log names the region the curator has open where their scope covers it (#863).
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await answerStateUnderLock(experienceId, userId, regionId, body);
  if (outcome.refusal) {
    const { status, ...body } = outcome.refusal;
    throw new Refusal(status, body);
  }
  return outcome.result!;
}

/**
 * The verdict itself, in one transaction under the row lock — the half of
 * `setExperienceState` that a batch answer (#852) calls for each of its rows,
 * so one row and a hundred are decided by the same statements. The handler
 * keeps what is about the request: the 404, the scope, the status code.
 */
export async function answerStateUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  answer: StateAnswer,
): Promise<{
  result?: ExperienceStateResult;
  refusal?: AnswerRefusal;
}> {
  // One kind of a place other sources still list (#1264): a verdict of its own.
  if (answer.membershipId !== undefined) {
    return answerKindListingUnderLock(experienceId, userId, logRegionId, { ...answer, membershipId: answer.membershipId });
  }
  const { membership, gone, note, reasonCode, expected } = answer;
  // One client, not pool.query('BEGIN') — see the note in curationEditController:
  // pg.Pool hands out an arbitrary idle client per call, so a transaction has
  // to be pinned or its statements land on different connections.
  const client = await pool.connect();
  let unusable: Error | undefined;
  let nextMembership: Membership;
  let nextGone: boolean;
  let before: { source_membership: string; gone: boolean; missing_since?: Date | null };
  try {
    await client.query('BEGIN');

    // Awaited at every call site, as on the neighbouring writers: a
    // `return refuse(…)` without it settles the try block while the ROLLBACK
    // is still in flight, and `finally` releases the client under it.
    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };

    // Both axes are written whatever the curator sent, the unsent one
    // defaulting to what is already there — so the axis nobody decided has to
    // be read under the lock that writes it. Two curators on one item is the
    // normal case, not a corner: every region-scoped curator covering any of
    // its regions sees it, as do its source's curator and every admin. From an
    // unlocked read, a verdict on one axis silently reverts a verdict on the
    // other, and the log would then assert `former` beside a column saying
    // `present`. Reverting `lost` costs more still: the place is no longer
    // gone (`placeGoneSql`), so the next clean run's missing detection
    // re-flags it and the item returns to the queue for good.
    const locked = await lockExperience<{ source_membership: string; missing_since: Date | null }>(
      client, experienceId, 'source_membership, missing_since',
    );
    // The existence check ran on the pool, on another connection and earlier
    // in time. A row deleted in that window leaves nothing to lock, and the
    // true answer is 404 — `setExperienceAdmission` guards the same gap.
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    before = { ...locked.row, gone: await placeGoneUnderLock(client, locked.lock) };
    nextMembership = membership ?? (before.source_membership as Membership);
    nextGone = gone ?? before.gone;

    // Does the row still look the way the curator saw it? Only the request can
    // say — a card drawn before the question was answered is otherwise
    // indistinguishable from a deliberate correction, and the difference hides
    // where it is least visible: "false alarm" over a recorded `former` is a
    // real transition, so no check on the verdict alone catches it.
    //
    // The flag is part of that picture, not a separate concern. A run that
    // finds the object again clears `missing_since` and touches neither axis
    // (`experienceUpsert.ts`), so a stale queue card matches on both while the
    // question it asks has been withdrawn — and answering "former" there
    // records as delisted an object the source currently lists, which no
    // detection predicate will ever raise again.
    //
    // Comparing state rather than refusing every decided row is what keeps a
    // verdict correctable. Refusing them wholesale made `former` and `lost`
    // terminal: detection re-flags neither, so one mis-click would remove an
    // object from the product with no remedy short of SQL.
    if (before.source_membership !== expected.membership
      || before.gone !== expected.gone
      || (before.missing_since != null) !== expected.flagged) {
      return await refuse({
        status: 409,
        error: 'Someone else answered this first — reload to see where it stands',
        sourceMembership: before.source_membership,
        gone: before.gone,
      });
    }

    const actions = decidedActions(before, nextMembership, nextGone);
    if (actions.length === 0) {
      // Nothing moved, and the state is the one the curator saw. With a flag
      // standing that is the false alarm — the one verdict with no transition
      // to name. With none, the question was already closed: taking it would
      // write a second `missing_dismissed` for nobody's change.
      if (before.missing_since == null) {
        return await refuse({
          status: 409,
          error: 'Already answered: this object is not waiting on a decision',
          sourceMembership: before.source_membership,
          gone: before.gone,
        });
      }
      actions.push('missing_dismissed');
    }

    // A verdict that moves whether the place is gone goes against the rule
    // that reads it, so it says why, as every hand-made act against a rule
    // does (#863). The card's schema asks it; this holds a batch's lost too.
    const goneMoves = nextGone !== before.gone;
    const unreasoned = goneMoves ? unreasonedGone(nextGone, reasonCode) : undefined;
    if (unreasoned) return await refuse(unreasoned);

    // Only a verdict that moves the place's standing writes its periods: a
    // false alarm or a listing verdict leaves them, and whose they are, as
    // they stand.
    if (goneMoves) {
      await setPlaceGone(client, locked.lock, nextGone, userId);
    }
    await setListingVerdict(client, locked.lock, nextMembership, { curatorId: userId, listingEnd: sourcedDay(answer.listingEnded) });

    // A verdict on the place as a whole: about no one membership.
    for (const action of actions) {
      await logCurationAct(client, {
        experienceId, curatorId: userId, action, regionId: logRegionId,
        reasonCode: goneMoves ? goneVerdictReason(action, reasonCode) : undefined,
        details: {
          membership: { old: before.source_membership, new: nextMembership },
          gone: { old: before.gone, new: nextGone },
          note: note ?? null,
        },
      });
    }
    await client.query('COMMIT');
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled: it
    // would otherwise carry an open transaction into the next request.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  return {
    result: {
      experienceId,
      sourceMembership: nextMembership,
      gone: nextGone,
    },
  };
}

/**
 * Publish an override's contents, but only when the override published the
 * object too.
 *
 * Split out on its own rather than an `if` inline in `setExperienceAdmission`,
 * which already carries the weight of two verdicts, a pin and a locked
 * re-read: one more branch there is the difference between this function
 * reading as one clause and reading as two. `publishes` decides everything —
 * an `auto` row was already visible, and this verdict says nothing about
 * whether anyone has read what is under it, so it must not publish a single
 * one of its pending rows.
 */
async function publishArrivalContents(
  client: PoolClient, lock: LockedExperience, reach: { locationIds?: number[]; treasureIds?: number[] } | null,
  decidedBy: number,
): Promise<{
  locationsPublished: number;
  treasureLinksPublished: number;
  treasuresPublished: number;
  withdrawalsReleased: number;
}> {
  if (reach === null) {
    return { locationsPublished: 0, treasureLinksPublished: 0, treasuresPublished: 0, withdrawalsReleased: 0 };
  }
  // Un-refusing an arrival is a publication (ADR-0025 § 4.5), and a publication
  // takes everything that arrived with the object, not only its own fields —
  // otherwise the button says "Put back" and the curator watches the museum
  // appear with no pin and no works, because nothing else here ever moves a
  // point or a link off `pending`. `publishContents` is `publishController.ts`'s
  // own answer to "which rows does a publish reach", shared rather than copied
  // so the two can never answer that question differently again: a
  // hand-written twin here would not have gained the `missing_since IS NULL`
  // guard the shared one already carries. By id, the rows the arrival's
  // section drew (`contentsReached`, #1290), read before the arrival was made
  // offered: another kind's rows under the same place stay that kind's.
  return publishContents(client, lock, decidedBy, reach.locationIds, reach.treasureIds);
}

/**
 * Answer a refusal.
 * POST /api/experiences/:id/admission
 * Body: { decision: 'confirm' | 'override', note?: string, remember?: boolean }
 *
 * Two answers, because a refusal has two and neither of them is a verdict about
 * the world (ADR-0024):
 *
 * - **confirm** — the rule was right. The row stays refused and hidden.
 * - **override** — the rule was wrong. The row is admitted again.
 *
 * A confirmation, and a put-back the curator chose to remember, pin `admission`
 * in `curated_fields`. The pin makes the answer durable against *runs*, in both
 * directions: a curator who has looked at the thing outranks the rule, so no
 * later run re-refuses an overridden row or re-admits a confirmed one while it
 * says what the pin answered (#1367). The sync's three admission writes all
 * skip a pinned row for that reason. A put-back not remembered (`remember:
 * false`, #1368, ADR-0097) admits the row for now and pins nothing; it leaves
 * the queue because the row is no longer refused.
 *
 * Durable against runs is not the same as final. `override` stays available on
 * a confirmed row, because confirming hides an object from everyone and a way
 * back that an earlier click can close is not a way back — the one thing this
 * endpoint must never become is the one-way door `setExperienceState` reasoned
 * itself out of. Confirmed rows are reachable in the queue's own kept-out list,
 * since `experienceOfferedToReaderSql` leaves them visible nowhere else.
 *
 * No `expected` block here, unlike `setExperienceState`. `confirm` uses the pin
 * as its concurrency check — it hides, so a second curator on a stale card must
 * not silently re-hide a row the first one just put back — while `override`
 * needs none: it reveals, and two curators clicking it reach the same state.
 */
export async function setExperienceAdmission(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof experienceAdmissionBodySchema>; caller: Express.User;
  },
): Promise<AdmissionResult> {
  const userId = caller.id;
  const userRole = caller.role;

  // The answered membership's source decides the scope: the one the body names,
  // else the refused one the verdict answers (#1264).
  const sourceId = await answeredSourceId(experienceId, body.membershipId, 'refused');
  if (sourceId === null) {
    throw notFound('Experience not found');
  }

  const { permitted, logRegionId } = await resolveExperienceScope(
    userId, userRole, experienceId, sourceId,
  );
  if (!permitted) {
    throw createError('You do not have curator permissions for this experience', 403);
  }

  // Named field by field. A card's confirmation always claims `admission`
  // (ADR-0067); its put-back claims it unless the curator chose otherwise on the
  // card (`remember`, #1368), which is the only say a request has in the pin.
  // The log names the region the curator has open where their scope covers it (#863).
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const outcome = await answerAdmissionUnderLock(experienceId, userId, regionId, {
    decision: body.decision, note: body.note, membershipId: body.membershipId,
    pin: body.decision === 'confirm' || body.remember !== false, reasonCode: body.reasonCode,
  });
  if (outcome.refusal) {
    const { status, ...body } = outcome.refusal;
    throw new Refusal(status, body);
  }
  // An override that admits, refuses or publishes the place changes what pairs it
  // with near places (#1950).
  await drainPairing();
  return outcome.result!;
}

/** The two answers to a refusal, and the curator's note. */
export interface AdmissionAnswer {
  decision: 'confirm' | 'override';
  note?: string;
  /** The membership the card named (#1264); absent, the refused one is picked. */
  membershipId?: number;
  /**
   * Whether the answer claims `admission`, so every later run keeps it. A
   * card's answer does: a person read one row and said why. A batch's does
   * not (ADR-0067): its confirmation closes the question with
   * `admission_answered_at`, its put-back admits the row for now, and the next
   * run applies the rule again. A card's put-back pins unless the curator
   * unticked "Remember a put-back on later runs" (`remember`, #1368).
   */
  pin?: boolean;
  /** Why the curator answered so, kept in the answer's log entry (#863). */
  reasonCode?: CurationReasonCode;
  /** Set when one answer settled a selection of many (#863). */
  bulk?: { syncLogId: number | null };
}

/** Answered by a card (the admission pin) or by a batch (the mark, ADR-0067). */
function admissionAnsweredBefore(row: { curated_fields: string[] | null; batch_answered: boolean }): boolean {
  return (row.curated_fields ?? []).includes('admission') || row.batch_answered === true;
}

/** The claims after an answer: a card's claims `admission`, a batch's claims nothing. */
function curatedAfterAnswer(curatedFields: string[] | null, pin: boolean): string[] {
  const before = curatedFields ?? [];
  return pin ? [...new Set([...before, 'admission'])] : before;
}

/**
 * The verdict itself, under the row lock, and the placement that may follow
 * it — the half of `setExperienceAdmission` a batch answer (#852) calls per
 * row. The handler keeps the 404, the scope and the status code.
 */
export async function answerAdmissionUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  { decision, note, pin = true, membershipId: namedMembershipId, reasonCode, bulk }: AdmissionAnswer,
): Promise<{ result?: AdmissionResult; refusal?: AnswerRefusal }> {
  const admitted = decision === 'override';
  const client = await pool.connect();
  let unusable: Error | undefined;
  // Read by the response after the transaction settles, so they have to be
  // hoisted out of the `try` block that assigns them.
  let publishes = false;
  let curationState: CheckValue<'source_records', 'curation_state'>;
  let locationsPublished = 0;
  let treasureLinksPublished = 0;
  let treasuresPublished = 0;
  let withdrawalsReleased = 0;
  try {
    await client.query('BEGIN');

    const refuse = async (refusal: AnswerRefusal): Promise<{ refusal: AnswerRefusal }> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };

    // Locked, for the same reason `setExperienceState` locks: every curator
    // covering any of the row's regions sees this card, and two answers racing
    // would leave the log asserting one verdict beside a column holding the
    // other.
    // The lock first, in a statement of its own. The existence check above ran
    // on the pool, on another connection and earlier in time. A row deleted in
    // that window leaves nothing to lock, and reading the membership off it
    // would answer 500 to a question whose true answer is 404.
    // `setExperienceState` guards the same gap.
    const locked = await lockExperience(client, experienceId);
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    // The verdict, its reason, the pin and the gate state are the membership's
    // (#822), read in the statement after the place's lock — the one every
    // writer of the membership takes. Its own statement because a statement's
    // snapshot is taken before it waits for the lock, and only the locked row
    // is re-read once it is granted (`db/locks.ts`). Which membership: the one
    // the card named (#1264), or the refused one where it named none.
    const read = await client.query(
      `SELECT m.id AS membership_id, m.kind_id, m.admission, m.admission_reason, m.curated_fields,
              m.curation_state, m.admission_answered_at IS NOT NULL AS batch_answered
         FROM experiences e
         LEFT JOIN ${MEMBERSHIPS} m ON m.id = ${membershipToAnswerSql('e.id', 'refused', '$2::int')}
        WHERE e.id = $1`,
      [experienceId, namedMembershipId ?? null],
    );
    // Present: a DELETE of the row waits on the lock this transaction holds.
    const before = read.rows[0];
    const membershipId = (before.membership_id as number | null) ?? null;
    const alreadyAnswered = admissionAnsweredBefore(before);

    // Putting a row back is allowed whatever the pin says, and confirming is
    // not. The asymmetry is the point: `override` is the way back, and a way
    // back that a previous answer can close is not one. It is also the safe
    // direction — it reveals rather than hides, and two curators both clicking
    // it reach the same state, so nothing is lost to a race.
    //
    // `confirm` keeps "already answered" (the pin, or a batch's mark) as its
    // concurrency check, because it hides: a second curator arriving at a
    // stale card must not silently re-hide a row the first one just put back.
    // That row is no longer `refused` anyway, so it is caught by the same
    // condition.
    //
    // A batch answers only open questions, in both directions (ADR-0067). Its
    // open-question read runs before this lock, so a card's answer can land
    // in between; a batch put-back over it would keep the card's pin and make
    // a batch's reversal of a person's answer permanent.
    const answerBlocked = alreadyAnswered && (!admitted || !pin);
    if (membershipId === null || before.admission !== 'refused' || answerBlocked) {
      return await refuse({
        status: 409,
        error: alreadyAnswered
          ? 'Someone else answered this first — reload to see where it stands'
          : 'Already answered: this row is not waiting on a refusal decision',
        admission: before.admission,
      });
    }

    const curated = curatedAfterAnswer(before.curated_fields as string[] | null, pin);
    // The reason is resolved here rather than in a CASE over $2. Postgres has to
    // deduce one type per placeholder, and a parameter used both as the value of
    // a varchar column and as the left side of a text comparison gives it two —
    // "inconsistent types deduced for parameter $2", which no mocked-pool test
    // can see and the first real click found immediately.
    //
    // Kept on a confirmed row: it is the record of what the rule objected to,
    // and the archaeology kind will be built by reading exactly these.
    // Cleared on an override, where it has stopped being true.
    const nextReason = admitted ? null : before.admission_reason;

    // A refusal overridden is a publication (ADR-0025 § 4.5): otherwise the
    // button says "Put back" and puts nothing anywhere — the curator
    // un-refuses a museum, watches it stay invisible, and has to find it again
    // in another queue to say yes a second time. Only an override, and only
    // from `pending`: an `auto` row was already visible and this verdict says
    // nothing about whether anyone read it; a `confirm` leaves an
    // already-invisible row invisible.
    //
    // `verified` rather than `auto`, because a person did look: they read the
    // card, the reason and the name, and overruled a rule about this specific
    // object. That claim is thinner than a full content pass — nobody checked
    // the description, the image or the treasures underneath — and that is the
    // deliberate cost of not asking the same question twice: the curator has
    // just answered "does this belong here", and asking "has anyone looked at
    // it" a moment later, about the same click, would be asking the same
    // question with different words.
    publishes = admitted && before.curation_state === 'pending';
    curationState = publishes
      ? 'verified'
      : (before.curation_state as CheckValue<'source_records', 'curation_state'>);

    // The verdict, the pin, the badge and the publication on the membership;
    // who decided, when and the note in the log entry below. One transaction,
    // one lock (#822).
    // The rows a put-back arrival releases, read before the verdict below
    // makes it offered (contentsReached).
    const reach = publishes ? await contentsReached(client, experienceId, { membershipId }) : null;
    await answerAdmissionOnMembership(client, locked.lock, membershipId, {
      admitted, pin, publishes, reason: nextReason, curated,
    });

    ({ locationsPublished, treasureLinksPublished, treasuresPublished, withdrawalsReleased } =
      await publishArrivalContents(client, locked.lock, reach, userId));

    // No placement for the admission columns themselves. Placement's insert
    // predicate is the `offeredLocationSql` pair — still offered, and not gone
    // from the world (ADR-0026) — and nothing else: it filters
    // neither `curation_state` nor `admission`, so a refused row was placed
    // exactly like any other one the moment its location landed, and
    // un-refusing it moves no geometry, no point and no membership by itself.
    // Verified on 2026-08-11 against a same-day clone of the live
    // `track_regions`: `SELECT count(*) FROM experience_regions WHERE
    // experience_id = <a refused row>` returned the same non-zero count as an
    // admitted row's, confirming the row was already placed. "Un-refusing
    // should re-place" is the intuitive answer and the wrong one — for the
    // admission columns.
    //
    // `publishArrivalContents` above is a different story: nothing about a row
    // being refused stops a later sync run deferring a withdrawal on one of
    // its locations, so an override that publishes an arrival's contents can
    // release one exactly as `publishController.ts`'s own publish can — same
    // unit, same consequence, so it gets the same follow-up below.

    // The membership answered (#1264), so a kept-out card reads its own
    // decision and note rather than the place's latest.
    await logCurationAct(client, {
      experienceId, curatorId: userId, action: admitted ? 'admission_overridden' : 'admission_confirmed',
      regionId: logRegionId, membership: membershipRead(before), reasonCode, bulk,
      details: {
        reason: before.admission_reason, note: note ?? null, published: publishes, pinned: pin,
        locations: locationsPublished, treasureLinks: treasureLinksPublished,
        treasures: treasuresPublished, withdrawalsReleased,
      },
    });

    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }

  const placementFields = await placeAfterAdmissionRelease(experienceId, withdrawalsReleased);

  return { result: {
    experienceId,
    admission: admitted ? 'admitted' : 'refused',
    published: publishes,
    // The rest mirrors `publish`'s own response, deliberately: a curator who
    // clicks "Put back" on an arrival gets both the admission verdict and
    // the publish outcome that came with it, in the shape the review page
    // already knows how to say in one sentence. Never a held field — an
    // override does not apply a proposal; that is `/publish`'s question, not
    // this one's, and a row holding one keeps its pointer and its own card.
    curationState,
    appliedFields: [],
    claimedFieldsSkipped: [],
    // Empty for the reason the two above are: a held field of a part is a
    // proposal too (ADR-0037), and an override answers none.
    appliedParts: [],
    fromSyncLogId: null,
    // Zero because this call answered no held row, not because none was open
    // (#722): a row holding a proposal keeps its pointer and its own card
    // through an override, exactly as the paragraph above says. The field is
    // present rather than absent so the one sentence the review page builds
    // from this shape needs no branch for which endpoint produced it.
    heldLeftOpen: 0,
    locationsPublished,
    treasureLinksPublished,
    treasuresPublished,
    withdrawalsReleased,
    ...placementFields,
  } };
}

/**
 * Place the object again if publishing its contents released a withdrawal,
 * and fold the outcome into the response.
 *
 * Split out on its own for the same reason `publishArrivalContents` is: one
 * more branch inline in `setExperienceAdmission` is the difference between
 * the function reading as a sequence of decisions and reading as a maze of
 * them. Run after `setExperienceAdmission`'s own `try`/`finally` has released
 * the client — after the COMMIT and off it, since `assignRegionsForExperiences`
 * opens a transaction of its own, the same reason `publishController.ts`
 * places after its own COMMIT rather than inside the transaction it just
 * closed.
 */
async function placeAfterAdmissionRelease(
  experienceId: number, withdrawalsReleased: number,
): Promise<Pick<AdmissionResult, 'placementFailed' | 'placementFailedWorldViews'>> {
  return placementReport(withdrawalsReleased === 0 ? [] : await placeAfterRelease(experienceId));
}

/**
 * Name each transition the call actually makes, so the log reads as events
 * rather than as a diff. Empty means nothing moved, which the caller
 * distinguishes: an asserted false alarm is a verdict and gets
 * `missing_dismissed`, while a verdict someone else already recorded is not
 * this curator's to log a second time.
 */
function decidedActions(
  existing: { source_membership: string; gone: boolean },
  membership: Membership,
  gone: boolean,
): PlaceVerdictAction[] {
  const actions: PlaceVerdictAction[] = [];
  if (membership === 'former' && existing.source_membership !== 'former') actions.push('marked_former');
  if (gone && !existing.gone) actions.push('marked_lost');
  // One restoration however many axes it undid — two identical rows would read
  // as two separate decisions.
  const restored = (membership === 'present' && existing.source_membership === 'former')
    || (!gone && existing.gone);
  if (restored) actions.push('state_restored');
  return actions;
}
