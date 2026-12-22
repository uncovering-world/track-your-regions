/**
 * A curator's answer to the series check (#2126, ADR-0218 decision 3,
 * ADR-0250), from its review card, and its take-back from the history.
 *
 * POST /api/experiences/:id/series-question            { answer, members? }
 * POST /api/experiences/:id/series-question/take-back
 *
 * - **A group of places** pins the shape `none` (`pinShape`): the place gives
 *   its pin up at once and stays in its kinds' lists, drawn by its parts once
 *   any is shown. Each member ticked becomes a part by a curator's record in
 *   the whole, as an add from the place's card writes it (`addWithin`), held to
 *   the same refusals: a loop or a chain over four places refuses the whole
 *   answer, naming the chain. Members are catalogue matches or places
 *   explicitly approved from the check's snapshot. The Catacombs of Rome is
 *   made a group of its four catacombs; the Airlift Memorial, whose three
 *   memorials the catalogue holds none of, a group with no part yet.
 * - **One place** is the answer alone, and the place is never asked again.
 * - **The same place as …** names another catalogue place, and the two are
 *   folded into one through the merge machinery (`mergePlaces`), the one owner
 *   of a merge, which refuses what it refuses: a place made of parts, two parts
 *   of one whole, two places of one kind. The lower id stays (ADR-0086 decision
 *   2): Medinet Habu folds into the Mortuary Temple of Ramesses III, 70 m from
 *   it. The answer is written inside the merge, naming it, and has no take-back
 *   of its own: the merge's Undo from the history asks the question again.
 * - **The take-back** withdraws the curator's records the answer wrote that
 *   still stand, then the pin where it is still the answer's, so the place
 *   stands at its sources' point again, and asks the question again. The same
 *   *Take back* undoes a group the World Heritage list answered, naming no
 *   curator (`seriesListAnswers.ts`, ADR-0260): it withdraws the records of the
 *   statements that answer wrote, and the list never answers that place again.
 *
 * Under the locks a curator's word on a part takes (`partRecordController.ts`):
 * the pairing key shared, the place and every member in the place order, the
 * key curators' words take in turn, and the region keys of all of them. The
 * scope is every place's, as an add asks of both of its places.
 */

import type { PoolClient } from 'pg';
import type { z } from 'zod/v4';
import type { SeriesAnswerTakenBack, SeriesQuestionAnswered } from '../../api/responses/seriesQuestion.js';
import { writeGroupCertification } from '../../db/groupCertificationWriter.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { shownByPartsSql } from '../../db/readerPredicates.js';
import { holdPairingShared, lockPlaces, pinShape, unpinShape, type LockedExperience } from '../../db/experienceWriter.js';
import { logCurationAct, logCurationActs } from '../../db/curationLogWriter.js';
import { WORLD_HERITAGE_LIST, answerSeriesQuestion, reopenSeriesQuestion } from '../../db/seriesQuestionWriter.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS, STATEMENT_SOURCE_ID } from '../../db/membership.js';
import { badRequest, createError, notFound, Refusal } from '../../middleware/errorHandler.js';
import type { idParamSchema } from '../../types/index.js';
import type { certificationBodySchema, seriesAnswerBodySchema, seriesTakeBackBodySchema } from '../../types/partSchemas.js';
import { addSelectedPlaces } from './seriesAdditions.js';
import { resolveExperienceScope } from './experienceScope.js';
import type { AnswerRefusal } from './lifecycleController.js';
import { withdrawCuratorPartRecord } from './membershipWriter.js';
import { placementReport } from './placementReport.js';
import { addWithin, holdPartWords, readPair, settle, type Authority } from './partRecordController.js';
import { mergePlaces } from './placeMerge.js';
import { placeAfterRelease } from './publishContents.js';
import { seriesQuestionOpenSql, seriesQuestionUnansweredSql } from './seriesQuestionPredicates.js';
import { withdrawStatementPartRecord } from '../../services/sync/statementPartWriter.js';
import { placeInSentence } from '@tyr/shared/commemorates';

type SeriesAnswer = z.output<typeof seriesAnswerBodySchema>;
export type Outcome<T> = { result: T; refusal?: undefined } | { refusal: AnswerRefusal; result?: undefined };

/** The region each place's history names: the one its curator's authority came from. */
type Regions = Map<number, number | null>;

/** Every place exists and the caller's scope reaches each as a place; refused otherwise. */
async function scopeOver(caller: Express.User, ids: readonly number[]): Promise<Regions> {
  const found = await pool.query<{ n: number }>('SELECT count(*)::int AS n FROM experiences WHERE id = ANY($1::int[])', [ids]);
  if (found.rows[0].n < ids.length) throw notFound('Experience not found');
  const regions: Regions = new Map();
  for (const id of ids) {
    const { permitted, logRegionId } = await resolveExperienceScope(caller.id, caller.role, id, 'place');
    if (!permitted) throw createError('You do not have curator permissions for every place of the group', 403);
    regions.set(id, logRegionId);
  }
  return regions;
}

/**
 * One transaction under the locks above, the place's first: `within` writes,
 * or answers a refusal that rolls everything back.
 */
export async function underLocks<T>(
  placeId: number, members: readonly number[], within: (client: PoolClient, locks: Map<number, LockedExperience>) => Promise<Outcome<T>>,
): Promise<Outcome<T>> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    await holdPairingShared(client);
    const locked = await lockPlaces(client, [placeId, ...members]);
    const refuse = async (refusal: AnswerRefusal): Promise<Outcome<T>> => {
      unusable = await rollbackQuietly(client);
      return { refusal };
    };
    if (!locked) return await refuse({ status: 404, error: 'Experience not found' });
    if ([...locked.values()].some(place => place.mergedInto !== null)) {
      return await refuse({ status: 409, error: 'A place of the group was merged into another. Reload to see where it stands.' });
    }
    await holdPartWords(client);
    await client.query('SELECT lock_place_regions($1::int[])', [[placeId, ...members]]);
    const locks = new Map([...locked].map(([id, place]) => [id, place.lock]));
    const outcome = await within(client, locks);
    if (outcome.refusal) return await refuse(outcome.refusal);
    await client.query('COMMIT');
    return outcome;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/** The open question of the place, read under its lock, or null where it is answered or no longer asked. */
export interface OpenQuestion {
  id: number;
  /** The catalogue places a group may take as its parts. */
  offered_ids: number[];
}

export async function openQuestion(client: PoolClient, placeId: number): Promise<OpenQuestion | null> {
  const open = await client.query<OpenQuestion>(
    `SELECT q.id, q.offered_ids FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id
      WHERE q.experience_id = $1 AND ${seriesQuestionOpenSql('q', 'e')} FOR UPDATE OF q`,
    [placeId],
  );
  return open.rows[0] ?? null;
}

const ANSWERED = 'This question was answered already, or the place changed since. Reload to see where it stands.';

/**
 * A curator's answer to the series question of a place.
 * POST /api/experiences/:id/series-question
 */
export async function answerSeriesQuestionRoute(
  { params: { id: placeId }, body, caller }: {
    params: z.output<typeof idParamSchema>; body: SeriesAnswer; caller: Express.User;
  },
): Promise<SeriesQuestionAnswered> {
  if (body.answer === 'same_place') return answerSamePlace(placeId, body.sameAs!, caller);
  const members = [...new Set(body.members ?? [])];
  if (members.includes(placeId)) throw badRequest('A place cannot be a part of itself');
  const regions = await scopeOver(caller, [placeId, ...members]);
  const answered = settle(body.answer === 'series'
    ? await answerGroupUnderLock(placeId, caller, members, regions, body.additions, body.certify)
    : await answerOnePlaceUnderLock(placeId, caller.id, regions.get(placeId) ?? null));
  // A group gives its pin up, and is placed by its parts: as every shape a curator pins.
  if (answered.answer !== 'series') return answered;
  return { ...answered, ...placementReport(await placeAfterRelease(placeId, 'A curator answered that experience %d is a group of places')) };
}

/** *A group of places*, with its parts ticked, under the locks; `regions` names the region each place's history records. */
async function answerGroupUnderLock(
  placeId: number, caller: Pick<Express.User, 'id' | 'role'>, members: readonly number[], regions: Regions,
  additions: SeriesAnswer['additions'], certify?: boolean,
): Promise<Outcome<SeriesQuestionAnswered>> {
  return underLocks(placeId, members, async (client, locks) => {
    const question = await openQuestion(client, placeId);
    if (question === null) return { refusal: { status: 409, error: ANSWERED } };
    const created = additions ? await addSelectedPlaces(client, placeId, caller, additions, locks, regions) : [];
    const selected = [...members, ...created];
    const offered = [...question.offered_ids, ...created];
    const refusal = await makeGroup(client, { placeId, offered }, locks, selected, caller, regions);
    if (refusal) return { refusal };
    const whole = locks.get(placeId)!;
    const region = regions.get(placeId) ?? null;
    const result = await recordAnswer(client, whole, question.id, caller.id, selected, region, created);
    if (certify) await writeGroupCertification(client, whole, selected, true, caller.id, region);
    return result;
  });
}

/**
 * *One place*, the answer alone, under the place's lock: for the card and for
 * a batch (`reviewAnswerDispatch.ts`), whose caller resolved the scope and the
 * region the history records.
 */
export async function answerOnePlaceUnderLock(
  placeId: number, userId: number, logRegionId: number | null,
): Promise<Outcome<SeriesQuestionAnswered>> {
  return underLocks(placeId, [], async (client, locks) => {
    const question = await openQuestion(client, placeId);
    if (question === null) return { refusal: { status: 409, error: ANSWERED } };
    return recordAnswer(client, locks.get(placeId)!, question.id, userId, null, logRegionId);
  });
}

/** The answer on the question and in the place's history: a group with its members, or one place where `members` is null. */
async function recordAnswer(
  client: PoolClient, place: LockedExperience, proposalId: number, userId: number, members: readonly number[] | null,
  logRegionId: number | null, created: number[] = [],
): Promise<Outcome<SeriesQuestionAnswered>> {
  const answer = members === null ? 'not_series' : 'series';
  await answerSeriesQuestion(client, place, answer, userId, { memberIds: members, created });
  await logCurationAct(client, {
    experienceId: place.id, curatorId: userId, action: 'series_question_answered', regionId: logRegionId,
    details: { proposalId, answer, ...(created.length ? { created } : {}), members: await namesOf(client, members ?? []) },
  });
  return { result: { experienceId: place.id, answer, members: [...members ?? []], mergeId: null } };
}

/**
 * *The same place as …*: the place asked and `sameAs` folded into one by the
 * merge machinery, the answer written in the merge's transaction under both
 * places' locks, so a question answered meanwhile rolls the merge back.
 */
async function answerSamePlace(placeId: number, sameAs: number, caller: Express.User): Promise<SeriesQuestionAnswered> {
  if (sameAs === placeId) throw badRequest('A place cannot be the same place as itself');
  const regions = await scopeOver(caller, [placeId, sameAs]);
  const open = await pool.query<{ id: number }>(
    `SELECT q.id FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id
      WHERE q.experience_id = $1 AND ${seriesQuestionOpenSql('q', 'e')}`,
    [placeId],
  );
  const proposalId = open.rows[0]?.id;
  if (proposalId === undefined) throw createError(ANSWERED, 409);
  const regionId = regions.get(placeId) ?? null;
  const merged = await mergePlaces({
    survivorId: Math.min(placeId, sameAs), foldedId: Math.max(placeId, sameAs), mergedBy: caller.id, reason: 'curator',
    regionId,
    within: async (client, mergeId, { survivor, folded }) => {
      const place = survivor.id === placeId ? survivor : folded;
      // Under both locks now: a part, a pin or an answer given since the read answers it, and the merge rolls back.
      const still = await client.query(
        `SELECT 1 FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id
          WHERE q.id = $1 AND ${seriesQuestionUnansweredSql('q', 'e')} FOR UPDATE OF q`,
        [proposalId],
      );
      if (still.rowCount === 0) throw createError(ANSWERED, 409);
      await answerSeriesQuestion(client, place, 'same_place', caller.id, { mergeId });
      await logCurationAct(client, {
        experienceId: placeId, curatorId: caller.id, action: 'series_question_answered', regionId,
        details: { proposalId, answer: 'same_place', mergeId, sameAs: (await namesOf(client, [sameAs]))[0] },
      });
    },
  });
  if (merged.refusal) throw new Refusal(merged.refusal.status, { error: merged.refusal.error });
  return { experienceId: placeId, answer: 'same_place', members: [], mergeId: merged.result!.mergeId };
}

/**
 * The members offered, the shape pinned, then the parts written one by one
 * under the chain rule: the refusal of the first member that may not be a
 * part, a group another place's merge would stand on among them
 * (`serialRefusal`), or null once the place is a group.
 */
async function makeGroup(
  client: PoolClient, { placeId, offered }: { placeId: number; offered: readonly number[] },
  locks: Map<number, LockedExperience>, members: readonly number[], caller: Pick<Express.User, 'id' | 'role'>,
  regions: Regions,
): Promise<AnswerRefusal | null> {
  if (members.some(id => !offered.includes(id))) {
    return { status: 409, error: 'A place ticked is not one of the parts Wikidata names. Reload to see the places offered.' };
  }
  const whole = locks.get(placeId)!;
  // The pin goes first: a place shown by its parts gives its coordinate up, and the pin keeps one no
  // record reports as the curator's (`pinShape`), which the take-back gives back. Its parts would
  // make it none first wherever they lie more than 1 km apart, with no such point kept (ADR-0255).
  await pinShape(client, whole, 'none', caller.id);
  for (const memberId of members) {
    const state = await readPair(client, placeId, memberId, caller);
    // Adding it would put it back, which the take-back could not undo: that is its card's act.
    if (state.curator === 'refused') {
      return { status: 409, error: `A curator kept ${placeInSentence(state.part_name)} out of ${placeInSentence(state.whole_name)}. Put it back from its card, or leave it unticked.` };
    }
    const authority: Authority = { userId: caller.id, wholeRegionId: regions.get(placeId) ?? null, partRegionId: regions.get(memberId) ?? null };
    // The step says a group's first part makes it a place made of parts; a loop or a fifth level is refused with its chain.
    const added = await addWithin(client, { whole, part: locks.get(memberId)! }, state, authority, { partId: memberId, makesWhole: true });
    if ('refusal' in added) return added.refusal;
  }
  return null;
}

/** The members by name, in the order given, as the history prints them. */
export async function namesOf(client: PoolClient, ids: readonly number[]): Promise<Array<{ id: number; name: string }>> {
  if (ids.length === 0) return [];
  const read = await client.query<{ id: number; name: string }>(
    'SELECT e.id, e.name FROM unnest($1::int[]) WITH ORDINALITY AS u(id, n) JOIN experiences e ON e.id = u.id ORDER BY u.n', [ids],
  );
  return read.rows;
}

/** The answered question of the place as the take-back finds it. */
interface Answered {
  answer: 'series' | 'not_series' | 'same_place';
  member_ids: number[] | null;
  /** The World Heritage list gave it, naming no curator (ADR-0260). */
  catalogue: boolean;
}

/**
 * Take back an answer to the series question of a place, a curator's or the
 * World Heritage list's: the question is asked again, of a curator only.
 * POST /api/experiences/:id/series-question/take-back
 */
export async function takeBackSeriesAnswer(
  { params: { id: placeId }, body: { answerLogId }, caller }: {
    params: z.output<typeof idParamSchema>; body: z.output<typeof seriesTakeBackBodySchema>; caller: Express.User;
  },
): Promise<SeriesAnswerTakenBack> {
  const found = await pool.query<Answered>(
    `SELECT answer, member_ids, answered_by_catalogue AS catalogue FROM experience_series_proposals
      WHERE experience_id = $1 AND answer IS NOT NULL`, [placeId],
  );
  const asked = found.rows[0];
  if (!asked) throw createError('This question has no answer to take back. Reload the history to see where it stands.', 409);
  // The merge is the answer: its own Undo takes it back, and asks the question again.
  if (asked.answer === 'same_place') {
    throw createError('This answer merged two places. Undo the merge from the history of the place that stayed.', 409);
  }
  // A member folded into another place since took its record with it: the survivor's is not the answer's.
  const live = await pool.query<{ id: number }>(
    'SELECT id FROM experiences WHERE id = ANY($1::int[]) AND merged_into_id IS NULL ORDER BY id', [asked.member_ids ?? []],
  );
  const members = live.rows.map(row => row.id);
  const regions = await scopeOver(caller, [placeId, ...members]);
  const taken = settle(await underLocks(placeId, members, async (client, locks): Promise<Outcome<SeriesAnswerTakenBack>> => {
    // The history row the take-back was offered on is the answer's own act: written at its moment.
    const now = await client.query<Answered & { pin_is_answer: boolean; shown: boolean }>(
      `SELECT q.answer, q.member_ids, q.answered_by_catalogue AS catalogue,
              coalesce(${shownByPartsSql('e')} AND e.shape_pinned_at = q.answered_at, false) AS pin_is_answer,
              EXISTS (SELECT 1 FROM experience_curation_log l
                       WHERE l.id = $2 AND l.experience_id = q.experience_id
                         AND l.action = 'series_question_answered' AND l.created_at = q.answered_at) AS shown
         FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id
        WHERE q.experience_id = $1 AND q.answer IS NOT NULL FOR UPDATE OF q`,
      [placeId, answerLogId],
    );
    const row = now.rows[0];
    // The members were read before the locks: an answer given again since is another row, with other members.
    if (!row || !row.shown) {
      return { refusal: { status: 409, error: 'This answer changed since. Reload the history to see where it stands.' } };
    }
    const place = locks.get(placeId)!;
    const withdrawn = row.answer === 'series'
      ? await withdrawMembers(client, { placeId, catalogue: row.catalogue }, locks, members, caller, regions)
      : [];
    // The parts go first, so the unpinned place is shaped by what it still holds (`default_shape()`).
    if (row.pin_is_answer) await unpinShape(client, place);
    await reopenSeriesQuestion(client, place);
    // A part or a pinned shape left standing answers the question, which the queue then does not ask.
    const reopened = await client.query<{ open: boolean }>(
      `SELECT ${seriesQuestionOpenSql('q', 'e')} AS open
         FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id WHERE q.experience_id = $1`,
      [placeId],
    );
    await logCurationAct(client, {
      experienceId: placeId, curatorId: caller.id, action: 'series_question_taken_back', regionId: regions.get(placeId),
      details: {
        answer: row.answer, withdrawn: await namesOf(client, withdrawn), askedAgain: reopened.rows[0]?.open === true,
        ...(row.catalogue ? { catalogue: WORLD_HERITAGE_LIST } : {}),
      },
    });
    return { result: { experienceId: placeId, withdrawn: withdrawn.length, shapeRestored: row.pin_is_answer } };
  }));
  if (asked.answer !== 'series') return taken;
  return { ...taken, ...placementReport(await placeAfterRelease(placeId, 'A curator took back that experience %d is a group of places')) };
}

/**
 * The records the answer wrote that still stand, withdrawn: a curator's
 * answer's are the curator's records, the World Heritage list's the records of
 * the statements it rests on (ADR-0260). The sources decide each pair again,
 * so a place only the answer made a part leaves the group. A record is the
 * answer's while it was last written at the answer's moment: a member a
 * curator took out since stays out, and one a curator added again since is
 * that curator's word. Answers the members withdrawn.
 */
async function withdrawMembers(
  client: PoolClient, { placeId, catalogue }: { placeId: number; catalogue: boolean },
  locks: Map<number, LockedExperience>, members: readonly number[], caller: Express.User, regions: Regions,
): Promise<number[]> {
  const whole = locks.get(placeId)!;
  // Compared in the database: the moment is held to the microsecond, a Date to the millisecond.
  const written = await client.query<{ experience_id: number }>(
    `SELECT rec.experience_id FROM ${MEMBERSHIPS} rec
       JOIN experience_series_proposals q ON q.experience_id = rec.whole_id
      WHERE rec.source_id = $3::int AND rec.whole_id = $1 AND rec.experience_id = ANY($2::int[])
        AND rec.admission = 'admitted' AND rec.updated_at = q.answered_at`,
    [placeId, members, catalogue ? STATEMENT_SOURCE_ID : CURATOR_SOURCE_ID],
  );
  const answers = new Set(written.rows.map(row => row.experience_id));
  const withdraw = catalogue ? withdrawStatementPartRecord : withdrawCuratorPartRecord;
  const withdrawn: number[] = [];
  for (const memberId of members) {
    if (!answers.has(memberId)) continue;
    const state = await readPair(client, placeId, memberId, caller);
    await withdraw(client, whole, locks.get(memberId)!);
    withdrawn.push(memberId);
    const details = { wholeId: placeId, partId: memberId, wholeName: state.whole_name, partName: state.part_name, keptOut: false };
    await logCurationActs(client, [
      { experienceId: placeId, curatorId: caller.id, action: 'part_taken_out', regionId: regions.get(placeId), details },
      { experienceId: memberId, curatorId: caller.id, action: 'part_taken_out', regionId: regions.get(memberId), details },
    ]);
  }
  return withdrawn;
}

/** Certification edits the group only. Its members and their visits are untouched. */
export async function setGroupCertification({ params: { id }, caller, body }: {
  params: { id: number }; caller: Express.User; body: z.output<typeof certificationBodySchema>;
}) {
  const regions = await scopeOver(caller, [id]);
  return settle(await underLocks(id, [], async (client, locks) => ({
    result: await writeGroupCertification(client, locks.get(id)!, body.members, body.certified, caller.id, regions.get(id) ?? null),
  })));
}
