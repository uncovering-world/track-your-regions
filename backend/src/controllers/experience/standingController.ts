/**
 * A curator's word on whether a place still stands (ADR-0217 decision 5,
 * #2649): gone, on a day or none and told how, or standing again. Whether its
 * sources still list it is the listing verdict's (`lifecycleController.ts`);
 * the two share nothing but the lock.
 *
 * It is a write of the place's standing periods as the curator's
 * (`setPlaceStanding`), so a run that later reports another view keeps it and
 * asks on the review page (`services/sync/lifetimeWrites.ts`). Whether the
 * place is gone is derived from those periods (`experiences.gone`), never set.
 *
 * A word that names a kind is that membership's standing (#3093): the
 * Serapeum, no longer there in Places of worship and standing in Archaeology,
 * stands again in Places of worship by *It still stands* there, its kind's list
 * opened as the place's is, and the place stands by every kind's standing
 * (`writeStandingInKind`). Whether the membership is gone is derived too
 * (`source_records.gone`).
 *
 * Every such word is written by `writeStanding`: a correction in the Dates
 * section, the dated fact `stood` (`datedFacts.ts`, ADR-0302), and a review
 * card's answer that the place is gone, a missing place's *Lost* and a visit
 * question's *gone* (`answerStandingWithin`).
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ExperienceStandingResult } from '../../api/responses/curation.js';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import type { idParamSchema, placeStandingBodySchema } from '../../types/index.js';
import { answersKind } from './experienceScope.js';
import { sourcedDay } from './kindListingController.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import {
  closedStanding, heldPeriodsOf, membershipStandingsOf, PLACE_END_FIRST, refuseAskedStanding, setPlaceStanding, standingTakenBack, strandedWords,
  writePlacePeriods, type HeldPeriods, type SourcedDate, type SourcedPeriod, type StandingAnswer, type StandingFault,
} from '../../db/placePeriodsWriter.js';
import { writeStandingInKind } from '../../services/sync/lifetimeWrites.js';
import { placeScope } from './pastPositionsController.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import type { AnswerRefusal } from './lifecycleController.js';
import type { DatedFactRefusal } from './datedFacts.js';
import { factKindsOf, loggedStarts, NOTHING_DIFFERS, type FactKind } from './kindStart.js';
import { heldPeriodOpenSql } from './heldPeriodPredicates.js';
import { GONE_REASON_CODES, type CurationReasonCode } from '@tyr/shared/curationLog';
import { latestDayOnEarth, MEMBERSHIP_ENDING, periodsFault, PLACE_STOOD, type PlaceEnding } from '@tyr/shared/lifetime';

/** A review card's answer that a place is gone, and whether it was gone as the curator saw it. */
export interface GoneVerdict {
  until?: { year: number; month: number | null; day: number | null } | null;
  ending?: PlaceEnding | null;
  reasonCode: CurationReasonCode;
  note?: string;
  expected: { gone: boolean };
}

/**
 * Record a place its source stopped listing as gone, the missing card's *Lost*.
 * POST /api/experiences/:id/standing
 */
export async function setExperienceStanding(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof placeStandingBodySchema>; caller: Express.User;
  },
): Promise<ExperienceStandingResult> {
  const { logRegionId } = await placeScope(experienceId, caller);
  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const { reasonCode, note, expected } = body;
  const outcome = await answerStandingUnderLock(experienceId, caller.id, regionId, { reasonCode, note, expected });
  if (outcome.refusal) {
    const { status, ...payload } = outcome.refusal;
    throw new Refusal(status, payload);
  }
  return outcome.result!;
}

/**
 * The answer itself, in one transaction under the row lock: the half a batch's
 * *lost* (`reviewAnswerDispatch.ts`) calls for each of its places, so one place
 * and a hundred are decided by the same statements.
 */
export async function answerStandingUnderLock(
  experienceId: number,
  userId: number,
  logRegionId: number | null,
  verdict: GoneVerdict,
): Promise<{ result?: ExperienceStandingResult; refusal?: AnswerRefusal }> {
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
    const answered = await answerStandingWithin(client, locked.lock, locked.row.gone, userId, logRegionId, verdict);
    if ('refusal' in answered) return await refuse(answered.refusal);
    await client.query('COMMIT');
    return { result: { experienceId, gone: answered.gone } };
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The answer's writes, in a transaction that already holds the place's lock,
 * the place's `gone` as the lock read it: what the missing card and a
 * question that asks whether a place is gone (`visitQuestionController.ts`,
 * #3085) both write. A refusal writes nothing, and the caller rolls back.
 */
export async function answerStandingWithin(
  client: PoolClient,
  lock: LockedExperience,
  placeGone: boolean,
  userId: number,
  logRegionId: number | null,
  verdict: GoneVerdict,
): Promise<{ gone: boolean } | { refusal: AnswerRefusal }> {
  if (placeGone !== verdict.expected.gone) {
    return { refusal: { status: 409, error: 'Someone else answered this first. Reload to see where it stands', gone: placeGone } };
  }
  if (placeGone) return { refusal: { status: 409, error: NOTHING_DIFFERS, gone: true } };
  if (!(GONE_REASON_CODES as readonly string[]).includes(verdict.reasonCode)) {
    return { refusal: { status: 400, error: 'Choose a reason this answer offers' } };
  }
  const end = { until: sourcedDay(verdict.until), ending: verdict.ending ?? null };
  const written = await writeStanding(client, lock, { before: placeGone, answer: { gone: true, end }, decidedBy: userId, kind: null });
  if ('refusal' in written) return { refusal: { ...written.refusal } };
  await logCurationAct(client, {
    experienceId: lock.id, curatorId: userId, regionId: logRegionId, action: 'marked_lost', reasonCode: verdict.reasonCode,
    details: { ...written.moved, note: verdict.note ?? null },
  });
  return { gone: written.moved.gone.new };
}

/** The kinds a standing is listed in beside the place's: each that holds one of its own. */
export async function kindsHoldingStanding(client: Pick<PoolClient, 'query'>, experienceId: number): Promise<FactKind[]> {
  const own = (await membershipStandingsOf(client, experienceId)).filter((one) => one.held);
  return own.length > 0 ? factKindsOf(client, experienceId, own.map((one) => one.kindId)) : [];
}

/** The list a kind holds of its own, or the place's where it holds none; the place's own where no kind is named. */
async function standingListOf(client: Pick<PoolClient, 'query'>, experienceId: number, kindId: number | null): Promise<HeldPeriods | undefined> {
  const own = kindId === null ? undefined : (await membershipStandingsOf(client, experienceId)).find((one) => one.kindId === kindId)?.held;
  return own ?? (await heldPeriodsOf(client, experienceId))[PLACE_STOOD];
}

/**
 * The standing of the place, or of its membership in a kind, as a reader is
 * told it. A kind stands only where the place does, so one whose own list is
 * still open on a place that has ended reads as ended with it, as its
 * membership does (`source_records.gone`).
 */
export async function heldStandingOf(
  client: Pick<PoolClient, 'query'>, experienceId: number, kind: FactKind | null,
): Promise<HeldPeriods | undefined> {
  const held = await standingListOf(client, experienceId, kind?.kindId ?? null);
  const last = held?.periods.at(-1);
  if (!held || !last || last.ended || !kind) return held;
  const place = (await standingListOf(client, experienceId, null))?.periods.at(-1);
  if (!place?.ended) return held;
  return { ...held, periods: [...held.periods.slice(0, -1), { ...last, ended: true, until: place.until, ending: place.ending }] };
}

/** The membership of the place in a kind: its row, its kind and its source. */
type Membership = Pick<FactKind, 'id' | 'kindId' | 'sourceId'>;

/** What a curator's word on a standing left, as the log names it; `standsIn` the kinds the place's *It still stands* opened with it. */
interface StandingMoved {
  gone: { old: boolean; new: boolean };
  until: { year: number; month: number | null; day: number | null } | null;
  ending: PlaceEnding | null;
  standsIn?: number[];
}

/**
 * Write a curator's word on whether the place, or its membership in a kind,
 * stands, under the place's lock, and settle every source's asked view of it.
 * `before` is whether it was gone. The caller has asked the kind's scope, logs
 * the act, and rolls back on a refusal.
 */
export async function writeStanding(
  client: PoolClient, lock: LockedExperience,
  { before, answer, decidedBy, kind }: { before: boolean; answer: StandingAnswer; decidedBy: number; kind: Membership | null },
): Promise<{ refusal: DatedFactRefusal } | { moved: StandingMoved & Record<string, unknown> }> {
  const reopened: number[] = [];
  const fault = await writeAnswer(client, lock, kind, answer, decidedBy, reopened);
  if (fault) return { refusal: faultRefusal(fault) };
  const { rows: [{ gone }] } = kind
    ? await client.query<{ gone: boolean }>(`SELECT m.gone FROM ${MEMBERSHIPS} m WHERE m.id = $1`, [kind.id])
    : await client.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [lock.id]);
  // A kind stands only where the place does: offered in that kind alone, a place whose own end holds is gone there too.
  if (kind && !answer.gone && gone) return { refusal: { status: 409, error: PLACE_END_FIRST } };
  await refuseAskedStanding(client, lock, decidedBy, kind?.kindId);
  const { until, ending } = answer.gone ? answer.end : { until: null, ending: null };
  return {
    moved: {
      gone: { old: before, new: gone },
      until: until && { year: until.year, month: until.month, day: until.day },
      ending,
      ...(reopened.length > 0 ? { standsIn: reopened } : {}),
    },
  };
}

/**
 * Write the place's standing with a start worded as a curator says, built or
 * opened (#3355), as the curator's list. No run asks about a curator's
 * standing, so a question on it that waits is answered first: it would
 * otherwise be dropped unread by the next run.
 */
export async function writeStandingStart(
  client: PoolClient, lock: LockedExperience, periods: readonly SourcedPeriod[],
  start: { old: SourcedDate | null; now: SourcedDate | null }, decidedBy: number,
): Promise<{ refusal: DatedFactRefusal } | { moved: Record<string, unknown> }> {
  const { rows } = await client.query(
    `SELECT 1 FROM record_period_questions q JOIN ${MEMBERSHIPS} m ON m.id = q.record_id
      WHERE m.experience_id = $1 AND q.says = $2 AND NOT q.of_membership AND ${heldPeriodOpenSql('q', 'm')} LIMIT 1`, [lock.id, PLACE_STOOD],
  );
  if (rows.length > 0) return { refusal: { status: 409, error: 'A question about these dates waits on the review page. Answer it first' } };
  await writePlacePeriods(client, lock, PLACE_STOOD, periods, { sourceId: CURATOR_SOURCE_ID, decidedBy });
  return { moved: { stoodFrom: loggedStarts(start.old, start.now) } };
}

/** Why a kind's answer wrote nothing: a day or a site that does not fit, or a word that waits on another (409). */
type KindAnswerFault = StandingFault | { refusal: string };

/**
 * A curator's word on one kind's standing: its list, its own or the place's,
 * closed or opened again as the place's is (`closedStanding`,
 * `standingTakenBack`), written as that kind's (`writeStandingInKind`).
 */
async function setKindStanding(
  client: PoolClient, lock: LockedExperience, kind: Omit<Membership, 'id'>, stood: readonly SourcedPeriod[],
  answer: StandingAnswer, decidedBy: number,
): Promise<KindAnswerFault | null> {
  const today = latestDayOnEarth(new Date());
  const standing = answer.gone ? closedStanding(stood, today, answer.end) : standingTakenBack(stood);
  const day = periodsFault(PLACE_STOOD, standing, today);
  if (day) return { day };
  const fault = await writeStandingInKind(client, lock, {
    kindId: kind.kindId, of: 'membership', standing, by: { sourceId: CURATOR_SOURCE_ID, decidedBy },
    placeBy: { sourceId: kind.sourceId, decidedBy: null },
  });
  if (!fault) return null;
  if ('placeEnded' in fault) return { refusal: PLACE_END_FIRST };
  return 'stranded' in fault ? { stranded: strandedWords(fault.stranded) } : { day: 'union' };
}

/** Why the writes wrote nothing: a kind outside the curator's scope holds the place as gone (409), or a day that does not fit (400). */
function faultRefusal(fault: KindAnswerFault): DatedFactRefusal {
  if ('refusal' in fault) return { status: 409, error: fault.refusal };
  return { status: 400, error: 'stranded' in fault ? fault.stranded : "That day does not fit the place's dates. Choose a day after it began, or none" };
}

/** The answer's writes: the kind's, or the place's and, where it stands again, its kinds' (`standsInItsKinds`). */
async function writeAnswer(
  client: PoolClient, lock: LockedExperience, kind: Membership | null, answer: StandingAnswer, decidedBy: number,
  reopened: number[],
): Promise<KindAnswerFault | null> {
  if (kind) {
    const stood = (await standingListOf(client, lock.id, kind.kindId))?.periods ?? [];
    return setKindStanding(client, lock, kind, stood, answer, decidedBy);
  }
  const fault = await setPlaceStanding(client, lock, answer, decidedBy);
  if (fault || answer.gone) return fault;
  return standsInItsKinds(client, lock, decidedBy, reopened);
}

/**
 * The kinds a place's *It still stands* opens again with it (#3093): each
 * membership gone on a list of its own whose source the curator's scope
 * reaches, as the curator's word on that kind (`setKindStanding`), so the
 * place does not stand where no kind offers it. The Serapeum, its end of 391
 * said yes to in both kinds, stands again in both. A museum closed as a museum
 * (`closed`) stays closed: its building standing again does not open it, as
 * the Rodin Gallery's building stands and its museum closed in 2016, and a
 * building whose museum and church both closed stands with both closed. A
 * kind outside the curator's scope stays as its own curators left it. Where
 * then no kind stands and one is still gone by an end other than *closed*,
 * the answer is refused, naming those kinds, whose curators answer first.
 * Each kind opened is added to `reopened`; a refusal or what is wrong where a
 * kind's list does not fit is returned, and the caller rolls back.
 */
async function standsInItsKinds(
  client: PoolClient, lock: LockedExperience, decidedBy: number, reopened: number[],
): Promise<KindAnswerFault | null> {
  const held = new Map((await membershipStandingsOf(client, lock.id)).map((one) => [one.kindId, one.held]));
  const closed = (kindId: number) => held.get(kindId)?.periods.at(-1)?.ending === MEMBERSHIP_ENDING;
  const { rows } = await client.query<{ kind_id: number; source_id: number }>(
    `SELECT m.kind_id, m.source_id FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1 AND m.gone ORDER BY m.kind_id`, [lock.id],
  );
  for (const row of rows) {
    const own = held.get(row.kind_id);
    if (!own || closed(row.kind_id) || !await answersKind(client, decidedBy, lock.id, row.source_id)) continue;
    const fault = await setKindStanding(
      client, lock, { kindId: row.kind_id, sourceId: row.source_id }, own.periods, { gone: false }, decidedBy,
    );
    if (fault) return fault;
    await refuseAskedStanding(client, lock, decidedBy, row.kind_id);
    reopened.push(row.kind_id);
  }
  const { rows: after } = await client.query<{ kind_id: number; name: string; gone: boolean }>(
    `SELECT m.kind_id, k.name, m.gone FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 ORDER BY k.display_priority, k.id`, [lock.id],
  );
  // A kind closed ended a use, not the building: the place may stand while every kind it is in is closed.
  const goneElse = after.filter((one) => one.gone && !closed(one.kind_id));
  if (after.some((one) => !one.gone) || goneElse.length === 0) return null;
  return { refusal: stillGoneIn(goneElse.map((one) => one.name)) };
}

/** Why a place's *It still stands* waits: "Places of worship still holds this place as gone. A curator of that kind answers first." */
function stillGoneIn(kinds: readonly string[]): string {
  return kinds.length === 1
    ? `${kinds[0]} still holds this place as gone. A curator of that kind answers first.`
    : `${kinds.slice(0, -1).join(', ')} and ${kinds.at(-1)} still hold this place as gone. A curator of those kinds answers first.`;
}
