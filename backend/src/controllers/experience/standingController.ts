/**
 * A curator's word on whether a place still stands (ADR-0217 decision 5,
 * #2649): gone, on a day or none and told how, or standing again. Whether its
 * sources still list it is the listing verdict's (`lifecycleController.ts`);
 * the two share nothing but the lock.
 *
 * The answer is a write of the place's standing periods as the curator's
 * (`setPlaceStanding`), so a run that later reports another view keeps it and
 * asks on the review page (`services/sync/lifetimeWrites.ts`). Whether the
 * place is gone is derived from those periods (`experiences.gone`), never set.
 *
 * An answer that names a kind is that membership's standing (#3093): the
 * Serapeum, no longer there in Places of worship and standing in Archaeology,
 * stands again in Places of worship by *It still stands* there, its kind's list
 * opened as the place's is, and the place stands by every kind's standing
 * (`writeStandingInKind`). Whether the membership is gone is derived too
 * (`source_records.gone`).
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { ExperienceStandingResult } from '../../api/responses/curation.js';
import type { PlaceStanding } from '../../api/responses/periods.js';
import { CURATOR_SOURCE_ID, KINDS, MEMBERSHIPS } from '../../db/membership.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import { loggedRegion } from '../../middleware/auth.js';
import { standingReasons, type idParamSchema, type placeStandingBodySchema } from '../../types/index.js';
import { answeredSourceId, answersKind, resolveExperienceScope } from './experienceScope.js';
import { sourcedDay } from './kindListingController.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import {
  closedStanding, heldPeriodsOf, membershipStandingsOf, PLACE_END_FIRST, refuseAskedStanding, setPlaceStanding, standingTakenBack, strandedWords,
  type PeriodEnd, type SourcedPeriod, type StandingAnswer, type StandingFault,
} from '../../db/placePeriodsWriter.js';
import { placeStandingsOf, writeStandingInKind } from '../../services/sync/lifetimeWrites.js';
import { answerFoundingUnderLock } from './placeFounding.js';
import { answerKindStartUnderLock, kindStartsOf } from './kindStart.js';
import { decidedByCurator } from '../../services/sync/standingByRole.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import type { AnswerRefusal } from './lifecycleController.js';
import type { CurationReasonCode } from '@tyr/shared/curationLog';
import { latestDayOnEarth, MEMBERSHIP_ENDING, periodsFault, PLACE_FOUNDED, PLACE_STOOD, samePlaceDate, type PlaceEnding } from '@tyr/shared/lifetime';

/** What a curator sends about whether a place stands, and whether it was gone as they saw it. */
export interface StandingVerdict {
  answer: 'gone' | 'stands';
  until?: { year: number; month: number | null; day: number | null } | null;
  ending?: PlaceEnding | null;
  reasonCode: CurationReasonCode;
  note?: string;
  /** The kind whose membership's standing this is; none for the place's own. */
  kindId?: number | null;
  /** Whether the place, or the kind's membership where one is named, was gone as the curator saw it. */
  expected: { gone: boolean };
}

/**
 * Record whether a place still stands.
 * POST /api/experiences/:id/standing
 */
export async function setExperienceStanding(
  { params: { id: experienceId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof placeStandingBodySchema>; caller: Express.User;
  },
): Promise<ExperienceStandingResult> {
  // Whether a place stands is the place's as a whole, as a listing verdict naming no kind is; a kind's is its source's.
  const membershipId = body.kindId == null ? undefined : await membershipInKind(experienceId, body.kindId);
  if (membershipId === null) throw notFound('The place is not offered in that kind');
  const sourceId = await answeredSourceId(experienceId, membershipId, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  // A kind's membership taken from the place since it was read: never the place's scope instead.
  if (membershipId !== undefined && sourceId === 'place') throw notFound('The place is not offered in that kind');
  const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);

  const regionId = await loggedRegion(caller, experienceId, body.regionId, logRegionId);
  const { answer, until, ending, reasonCode, note, kindId, expected } = body;
  const outcome = await answerOf(experienceId, caller.id, regionId, body)
    ?? await answerStandingUnderLock(experienceId, caller.id, regionId, {
      answer: answer as StandingVerdict['answer'], until, ending, reasonCode, note, kindId, expected: { gone: expected.gone },
    });
  if (outcome.refusal) {
    const { status, ...payload } = outcome.refusal;
    throw new Refusal(status, payload);
  }
  return outcome.result!;
}

/**
 * A founding or a kind's start, each written by its own writer: a founding is
 * the place's own (#3174), written as the curator's, a standing it started
 * moving with it; a start is a kind's (#3133). Null for a standing answer.
 */
async function answerOf(
  experienceId: number, userId: number, regionId: number | null, body: z.output<typeof placeStandingBodySchema>,
): Promise<{ result?: ExperienceStandingResult; refusal?: AnswerRefusal } | null> {
  const { reasonCode, note, expected } = body;
  if (body.answer === 'founded') {
    return answerFoundingUnderLock(experienceId, userId, regionId, {
      founded: body.founded ?? null, reasonCode, note, expected: { founded: expected.founded ?? null },
    });
  }
  if (body.answer === 'began') {
    return answerKindStartUnderLock(experienceId, userId, regionId, {
      kindId: body.kindId!, began: body.began ?? null, reasonCode, note, expected: { began: expected.began ?? null },
    });
  }
  return null;
}

/** The place's membership in a kind, by its id; null where the place holds none there. */
async function membershipInKind(experienceId: number, kindId: number): Promise<number | null> {
  const { rows: [row] } = await pool.query<{ id: number }>(
    `SELECT m.id FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1 AND m.kind_id = $2`, [experienceId, kindId],
  );
  return row?.id ?? null;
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
  verdict: StandingVerdict,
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
 * the place's `gone` as the lock read it: what the standing card and a
 * question that asks whether a place is gone (`visitQuestionController.ts`,
 * #3085) both write, so a curator's *gone* is one act wherever it is given.
 * A refusal writes nothing, and the caller rolls back.
 */
export async function answerStandingWithin(
  client: PoolClient,
  lock: LockedExperience,
  placeGone: boolean,
  userId: number,
  logRegionId: number | null,
  verdict: StandingVerdict,
): Promise<{ gone: boolean } | { refusal: AnswerRefusal }> {
  const experienceId = lock.id;
  const answered = await answeredStanding(client, experienceId, placeGone, verdict);
  if ('refusal' in answered) return answered;
  const { kind, before } = answered;
  // A kind's standing is its source's: asked again of the membership the lock found, whatever was read before it.
  if (kind && !await answersKind(client, userId, experienceId, kind.sourceId)) {
    return { refusal: { status: 403, error: 'You do not have curator permissions for this experience' } };
  }
  const end: PeriodEnd = { until: sourcedDay(verdict.until), ending: verdict.ending ?? null };
  const correcting = before && verdict.answer === 'gone';
  const stood = kind?.stood ?? (correcting ? (await heldPeriodsOf(client, experienceId))[PLACE_STOOD]?.periods ?? [] : []);
  const refusal = verdictRefusal(verdict, before, stood, end);
  if (refusal) return { refusal };

  const answer: StandingAnswer = verdict.answer === 'gone' ? { gone: true, end } : { gone: false };
  const reopened: number[] = [];
  const fault = await writeAnswer(client, lock, kind, answer, userId, reopened);
  if (fault) return { refusal: faultRefusal(fault) };
  const { rows: [{ gone }] } = await client.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [experienceId]);
  const after = kind ? (await membershipStandingOf(client, experienceId, kind.kindId))?.gone ?? gone : gone;
  // A kind stands only where the place does: offered in that kind alone, a place whose own end holds is gone there too.
  if (kind && !answer.gone && after) {
    return { refusal: { status: 409, error: PLACE_END_FIRST, gone: true } };
  }
  await refuseAskedStanding(client, lock, userId, kind?.kindId);
  await logCurationAct(client, {
    experienceId, curatorId: userId, regionId: logRegionId,
    action: verdict.answer === 'gone' ? 'marked_lost' : 'state_restored',
    reasonCode: verdict.reasonCode,
    ...(kind ? { membership: { id: kind.id, kindId: kind.kindId } } : {}),
    details: {
      gone: { old: before, new: after },
      until: end.until && { year: end.until.year, month: end.until.month, day: end.until.day },
      ending: end.ending,
      note: verdict.note ?? null,
      ...(reopened.length > 0 ? { standsIn: reopened } : {}),
    },
  });
  return { gone };
}

/**
 * What an answer is about: the place, or its membership in the kind named,
 * and whether it was gone, as the card drew it. A kind the place is not
 * offered in is refused, and so is a card drawn before another curator
 * answered: it reads as a deliberate correction from the request alone, so
 * the request says what it saw.
 */
async function answeredStanding(
  client: PoolClient, experienceId: number, placeGone: boolean, verdict: StandingVerdict,
): Promise<{ kind: MembershipStanding | null; before: boolean } | { refusal: AnswerRefusal }> {
  const kind = verdict.kindId == null ? null : await membershipStandingOf(client, experienceId, verdict.kindId);
  if (verdict.kindId != null && !kind) return { refusal: { status: 404, error: 'The place is not offered in that kind' } };
  const before = kind ? kind.gone : placeGone;
  if (before !== verdict.expected.gone) {
    return { refusal: { status: 409, error: 'Someone else answered this first. Reload to see where it stands', gone: before } };
  }
  return { kind, before };
}

/**
 * Why an answer writes nothing, against what the place, or its membership in
 * the kind named, holds (`before`, `stood`); null where it is written.
 */
function verdictRefusal(verdict: StandingVerdict, before: boolean, stood: readonly SourcedPeriod[], end: PeriodEnd): AnswerRefusal | null {
  // A gone place's end changes to whatever the curator tells, a day not
  // known among them: a museum's end read off its building's demolition
  // is taken back to none (`closedStanding`).
  const last = stood.at(-1);
  const moves = verdict.answer === 'stands'
    ? before
    : !before || !last || !samePlaceDate(last.until, end.until) || last.ending !== end.ending;
  if (!moves) return { status: 409, error: 'Already answered: nothing here differs from what is recorded', gone: before };
  if (!standingReasons(verdict.answer, before).includes(verdict.reasonCode)) {
    return { status: 400, error: 'Choose a reason this answer offers' };
  }
  return null;
}

/** Why a kind's answer wrote nothing: a day or a site that does not fit, or a word that waits on another (409). */
type KindAnswerFault = StandingFault | { refusal: string };

/** A membership's standing as the place's lock reads it: whether it is gone, and the list it stands by, its own or the place's. */
interface MembershipStanding { id: number; kindId: number; sourceId: number; gone: boolean; stood: readonly SourcedPeriod[] }

async function membershipStandingOf(client: PoolClient, experienceId: number, kindId: number): Promise<MembershipStanding | null> {
  const { rows: [row] } = await client.query<{ id: number; source_id: number; gone: boolean }>(
    `SELECT m.id, m.source_id, m.gone FROM ${MEMBERSHIPS} m WHERE m.experience_id = $1 AND m.kind_id = $2`, [experienceId, kindId],
  );
  if (!row) return null;
  const { stored, storedMembership } = await placeStandingsOf(client, experienceId, kindId);
  return {
    id: row.id, kindId, sourceId: row.source_id, gone: row.gone,
    stood: storedMembership?.periods ?? stored[PLACE_STOOD]?.periods ?? [],
  };
}

/**
 * A curator's word on one kind's standing: its list, its own or the place's,
 * closed or opened again as the place's is (`closedStanding`,
 * `standingTakenBack`), written as that kind's (`writeStandingInKind`).
 */
async function setKindStanding(
  client: PoolClient, lock: LockedExperience, kind: Pick<MembershipStanding, 'kindId' | 'sourceId' | 'stood'>,
  answer: StandingAnswer, decidedBy: number,
): Promise<KindAnswerFault | null> {
  const today = latestDayOnEarth(new Date());
  const standing = answer.gone ? closedStanding(kind.stood, today, answer.end) : standingTakenBack(kind.stood);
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
function faultRefusal(fault: KindAnswerFault): AnswerRefusal {
  if ('refusal' in fault) return { status: 409, error: fault.refusal, gone: true };
  return { status: 400, error: 'stranded' in fault ? fault.stranded : "That day does not fit the place's dates. Choose a day after it began, or none" };
}

/** The answer's writes: the kind's, or the place's and, where it stands again, its kinds' (`standsInItsKinds`). */
async function writeAnswer(
  client: PoolClient, lock: LockedExperience, kind: MembershipStanding | null, answer: StandingAnswer, decidedBy: number,
  reopened: number[],
): Promise<KindAnswerFault | null> {
  if (kind) return setKindStanding(client, lock, kind, answer, decidedBy);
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
      client, lock, { kindId: row.kind_id, sourceId: row.source_id, stood: own.periods }, { gone: false }, decidedBy,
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

const shownPeriod = ({ from, ended, until, ending }: SourcedPeriod) => ({ from, ended, until, ending });

/**
 * Each kind that holds a standing of its own, with its list, whether the
 * place is gone there, and whether `caller` may answer it: a kind's standing
 * is its source's, so a curator scoped to Archaeology reads Places of
 * worship's dates and is not offered its answers.
 */
async function kindStandingsOf(client: PoolClient, experienceId: number, caller: Express.User): Promise<PlaceStanding['kinds']> {
  const own = (await membershipStandingsOf(client, experienceId)).filter((one) => one.held);
  if (own.length === 0) return [];
  const { rows } = await client.query<{ kind_id: number; source_id: number; name: string; gone: boolean }>(
    `SELECT m.kind_id, m.source_id, k.name, m.gone FROM ${MEMBERSHIPS} m JOIN ${KINDS} k ON k.id = m.kind_id
      WHERE m.experience_id = $1 AND m.kind_id = ANY($2::int[]) ORDER BY k.display_priority, k.id`,
    [experienceId, own.map((one) => one.kindId)],
  );
  return Promise.all(rows.map(async (row) => {
    const held = own.find((one) => one.kindId === row.kind_id)!.held;
    const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, row.source_id, client);
    return {
      kindId: row.kind_id, kindName: row.name, gone: row.gone, periods: held!.periods.map(shownPeriod),
      byCurator: decidedByCurator(held), canAnswer: permitted,
    };
  }));
}

/**
 * The place's standing as the curate dialog shows it (#2649): its standing
 * periods for every kind, whose view they are, and the item that source knows
 * the place by, and the founding of the institution it is (#3174).
 * GET /api/experiences/:id/standing
 */
export async function getExperienceStanding(
  { params: { id: experienceId }, caller }: { params: z.output<typeof idParamSchema>; caller: Express.User },
): Promise<PlaceStanding> {
  const sourceId = await answeredSourceId(experienceId, undefined, 'named');
  if (sourceId === null) throw notFound('Experience not found');
  const { permitted } = await resolveExperienceScope(caller.id, caller.role, experienceId, sourceId);
  if (!permitted) throw createError('You do not have curator permissions for this experience', 403);
  const client = await pool.connect();
  try {
    const lists = await heldPeriodsOf(client, experienceId);
    const held = lists[PLACE_STOOD];
    const { rows: [place] } = await client.query<{ gone: boolean; source: string | null; item: string | null; founding_claimed: boolean }>(
      `SELECT e.gone, src.name AS source, $3 = ANY(e.curated_fields) AS founding_claimed,
              (SELECT m.external_id FROM ${MEMBERSHIPS} m
                WHERE m.experience_id = e.id AND m.source_id = src.id AND m.external_id ~ '^Q[1-9][0-9]*$'
                ORDER BY m.id LIMIT 1) AS item
         FROM experiences e LEFT JOIN experience_sources src ON src.id = $2
        WHERE e.id = $1`,
      [experienceId, held?.sourceId ?? null, PLACE_FOUNDED],
    );
    if (!place) throw notFound('Experience not found');
    return {
      gone: place.gone,
      periods: (held?.periods ?? []).map(shownPeriod),
      kinds: await kindStandingsOf(client, experienceId, caller),
      source: held && held.sourceId !== CURATOR_SOURCE_ID ? place.source : null,
      item: held && held.sourceId !== CURATOR_SOURCE_ID ? place.item : null,
      byCurator: decidedByCurator(held),
      founded: lists[PLACE_FOUNDED]?.periods[0]?.from ?? null,
      foundingByCurator: place.founding_claimed,
      starts: await kindStartsOf(client, experienceId, caller, held?.periods ?? []),
    };
  } finally {
    client.release();
  }
}
