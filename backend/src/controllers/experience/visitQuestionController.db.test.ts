import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { reviewQueueQuerySchema } from '../../types/index.js';
import { getJevUsage } from '../admin/jevUsageController.js';
import { answerRow } from './reviewAnswerDispatch.js';
import { getReviewQueue } from './reviewQueueController.js';
import { answerStandingUnderLock } from './standingController.js';
import { offeredPlaces } from '../../services/sync/visit/visitQuestions.js';
import { askedSql } from '../../services/sync/visit/visitSuggestions.js';
import { answerVisitQuestionUnderLock } from './visitQuestionController.js';

/**
 * A curator's answer to a run's question about an offered place with nothing
 * to see (#1770), executed against PostgreSQL: the question as the queue
 * shows it, both answers under the place's lock, and the batch's.
 *
 * The fixture is Eboracum, Roman York, as the survey of 2026-10-21 found it in
 * Archaeology: offered, no visit witness vouching for it, and read by Jev as
 * not a place (a Roman town under a living city, whose remains are shown in
 * other places' cards). Ids are the fixture's own, deleted before and after.
 */

const EBORACUM = 9771;
/** A place made a part of the fixture, as Seven Sisters holds its buildings. */
const A_PART = 9772;
const QID = 'Q9771001';
const NAME = 'Eboracum (visit question fixture)';
const ADMIN = '00000000-0000-4000-8000-000000009771';

let adminId = 0;
let membershipId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[A_PART, EBORACUM]]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(-1.0803, 53.9623), 4326))`,
    [EBORACUM, NAME],
  );
  membershipId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Archaeology' RETURNING id`,
    [EBORACUM, QID],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_visit_questions (membership_id, witnesses, reading, confidence)
     VALUES ($1, '{}', 'not-a-place', 0.9)`,
    [membershipId],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const caller = () => ({ id: adminId, role: 'admin' } as Express.User);
const queue = () => getReviewQueue({ query: reviewQueueQuerySchema.parse({ q: NAME }), caller: caller() });

const state = async () => (await pool.query<{
  admission: string; pinned: boolean; admission_code: string | null;
  answer: string | null; answered_by: number | null; answered: boolean;
}>(
  `SELECT m.admission, ('admission' = ANY(m.curated_fields)) AS pinned, m.admission_code,
          q.answer, q.answered_by, q.answered_at IS NOT NULL AS answered
     FROM source_records m JOIN experience_visit_questions q ON q.membership_id = m.id
    WHERE m.id = $1`,
  [membershipId],
)).rows[0];

const answer = (decision: 'keep' | 'refuse') =>
  answerVisitQuestionUnderLock(EBORACUM, adminId, null, { decision, membershipId, note: 'Roman York is the city' });

describe("a run's question about a place with nothing to see, in the queue", () => {
  it('is one card naming the witnesses and the reading it was raised on', async () => {
    const read = await queue();

    expect(read.order).toEqual([expect.objectContaining({ kind: 'visit-question', id: EBORACUM })]);
    expect(read.visitQuestions).toEqual([expect.objectContaining({
      id: EBORACUM, membership_id: membershipId, kind_name: 'Archaeology',
      visit_question: expect.objectContaining({ witnesses: [], reading: 'not-a-place', confidence: 0.9 }),
    })]);
  });

  it('asks nothing once the place holds a part, as Seven Sisters holds its buildings: a whole is never refused (#3308)', async () => {
    await pool.query(
      "INSERT INTO experiences (id, name, location) VALUES ($1, 'A part of it (fixture)', ST_SetSRID(ST_MakePoint(-1.08, 53.96), 4326))",
      [A_PART],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curated_fields, curation_state, published_at)
       VALUES ($1, $2, 11, 'curator-9771-9772', 'admitted', ARRAY['admission']::varchar[], 'verified', NOW())`,
      [A_PART, EBORACUM],
    );
    expect((await queue()).visitQuestions).toEqual([]);
    expect((await answer('refuse')).refusal).toMatchObject({ status: 409 });
    expect(await state()).toMatchObject({ admission: 'admitted', answer: null });
  });

  it('asks nothing once a curator confirmed it a group of places with no part yet (#3308)', async () => {
    await pool.query("UPDATE experiences SET shape = 'none', shape_pinned_by = $2, shape_pinned_at = NOW() WHERE id = $1", [EBORACUM, adminId]);
    expect((await queue()).visitQuestions).toEqual([]);
  });

  it('asks nothing once a curator pinned the admission another way', async () => {
    await pool.query(
      `UPDATE source_records SET curated_fields = '{admission}', admission_pin_verdict = 'admitted'
        WHERE id = $1`,
      [membershipId],
    );
    expect((await queue()).visitQuestions).toEqual([]);
  });
});

describe("a curator's answer to it", () => {
  it('refuses the place from the kind as a curator does, pinned, and in the kept-out list', async () => {
    const outcome = await answer('refuse');

    expect(outcome.result).toEqual({ experienceId: EBORACUM, membershipId, answer: 'refused', admission: 'refused' });
    expect(await state()).toEqual({
      admission: 'refused', pinned: true, admission_code: 'nothing-to-see',
      answer: 'refused', answered_by: adminId, answered: true,
    });
    const log = await pool.query(
      "SELECT record_id, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'visit_question_answered'",
      [EBORACUM],
    );
    expect(log.rows[0].record_id).toBe(membershipId);
    expect(log.rows[0].details).toMatchObject({
      answer: 'refused', reading: 'not-a-place', confidence: 0.9, witnesses: [], note: 'Roman York is the city',
    });
    const read = await queue();
    expect(read.visitQuestions).toEqual([]);
    expect(read.keptOut).toEqual([expect.objectContaining({
      id: EBORACUM, membership_id: membershipId, admission_why: { code: 'nothing-to-see', evidence: {} }, answer_note: 'Roman York is the city',
    })]);
  });

  it('keeps the place as it was, and the question is answered', async () => {
    const outcome = await answer('keep');

    expect(outcome.result).toMatchObject({ answer: 'kept', admission: 'admitted' });
    expect(await state()).toEqual({
      admission: 'admitted', pinned: false, admission_code: null, answer: 'kept', answered_by: adminId, answered: true,
    });
    expect((await queue()).visitQuestions).toEqual([]);
  });

  it('refuses a second answer with nothing written', async () => {
    await answer('keep');

    expect((await answer('refuse')).refusal).toMatchObject({ status: 409 });
    expect(await state()).toMatchObject({ admission: 'admitted', answer: 'kept' });
  });

  it("counts toward Jev's agreement: a refusal agrees with the reading", async () => {
    const before = (await getJevUsage()).byQuestion.find((q) => q.question === 'visits')!;
    await answer('refuse');
    const after = (await getJevUsage()).byQuestion.find((q) => q.question === 'visits')!;

    expect([after.compared - before.compared, after.agreed - before.agreed]).toEqual([1, 1]);
  });
});

describe('a batch answer to it', () => {
  const who = () => ({ experienceId: EBORACUM, userId: adminId, logRegionId: null, runId: null, membershipId });

  it('refuses accept, since a refusal pins and a batch pins nothing (ADR-0067)', async () => {
    expect(await answerRow(who(), 'visit-question', 'accept')).toMatchObject({ refusal: { status: 409 } });
    expect(await state()).toMatchObject({ admission: 'admitted', pinned: false, answer: null });
  });

  it('keeps on reject', async () => {
    expect(await answerRow(who(), 'visit-question', 'reject')).toEqual({ did: { visitQuestions: 1 } });
    expect(await state()).toMatchObject({ admission: 'admitted', answer: 'kept' });
  });

  it('refuses a row that names no kind', async () => {
    expect(await answerRow({ ...who(), membershipId: null }, 'visit-question', 'reject'))
      .toMatchObject({ refusal: { status: 409 } });
  });
});

/**
 * A question about a place Jev reads as gone (#3085): the fixture read as the
 * Statue of Francisco Franco in Melilla is, removed in February 2021 while its
 * Wikidata item states no end, offered in two kinds, each with its question.
 */
describe('a question whether a place is gone', () => {
  let secondId = 0;

  beforeEach(async () => {
    await pool.query("UPDATE experience_visit_questions SET reading = 'gone', confidence = 0.94 WHERE membership_id = $1", [membershipId]);
    secondId = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = 'Monuments & memorials' RETURNING id`,
      [EBORACUM, QID],
    )).rows[0].id;
    await pool.query(
      "INSERT INTO experience_visit_questions (membership_id, witnesses, reading, confidence) VALUES ($1, '{formal}', 'gone', 0.94)",
      [secondId],
    );
  });

  const answers = async () => (await pool.query<{ membership_id: number; answer: string | null }>(
    'SELECT membership_id, answer FROM experience_visit_questions WHERE membership_id = ANY($1::int[]) ORDER BY membership_id',
    [[membershipId, secondId]],
  )).rows;
  const gone = async () => (await pool.query<{ gone: boolean }>('SELECT gone FROM experiences WHERE id = $1', [EBORACUM])).rows[0].gone;

  it('is answered gone since 2021: the place is gone, kept, and every kind\'s question answered', async () => {
    const outcome = await answerVisitQuestionUnderLock(EBORACUM, adminId, null, {
      decision: 'gone', membershipId, until: { year: 2021, month: 2, day: null }, ending: 'removed', reasonCode: 'missing-from-rule',
    });

    expect(outcome.result).toEqual({ experienceId: EBORACUM, membershipId, answer: 'gone', admission: 'admitted' });
    expect(await gone()).toBe(true);
    expect(await state()).toMatchObject({ admission: 'admitted', pinned: false, answer: 'gone' });
    expect(await answers()).toEqual([
      { membership_id: membershipId, answer: 'gone' }, { membership_id: secondId, answer: 'gone' },
    ]);
    const log = await pool.query<{ action: string; reason_code: string | null; details: Record<string, unknown> }>(
      'SELECT action, reason_code, details FROM experience_curation_log WHERE experience_id = $1 ORDER BY id', [EBORACUM],
    );
    expect(log.rows.map((row) => row.action)).toEqual(['marked_lost', 'visit_question_answered', 'visit_question_answered']);
    expect(log.rows[0]).toMatchObject({
      reason_code: 'missing-from-rule', details: { until: { year: 2021, month: 2, day: null }, ending: 'removed' },
    });
    expect((await queue()).visitQuestions).toEqual([]);
  });

  it('is answered still there: nothing written on the place, every kind\'s question answered', async () => {
    const outcome = await answerVisitQuestionUnderLock(EBORACUM, adminId, null, {
      decision: 'stands', membershipId: secondId, reasonCode: 'never-gone',
    });

    expect(outcome.result).toMatchObject({ answer: 'stands', admission: 'admitted' });
    expect(await gone()).toBe(false);
    expect(await answers()).toEqual([
      { membership_id: membershipId, answer: 'stands' }, { membership_id: secondId, answer: 'stands' },
    ]);
  });

  it('is answered gone for every kind, one whose run has not asked yet among them', async () => {
    await pool.query('DELETE FROM experience_visit_questions WHERE membership_id = $1', [secondId]);
    const monuments = async () => (await offeredPlaces(6)).map((place) => place.membershipId);
    expect(await monuments()).toContain(secondId);

    await answerVisitQuestionUnderLock(EBORACUM, adminId, null, { decision: 'gone', membershipId, reasonCode: 'other' });

    expect(await monuments()).not.toContain(secondId);
  });

  it("is closed when another kind's run wrote it after a curator said the place still stands", async () => {
    await pool.query('DELETE FROM experience_visit_questions WHERE membership_id = $1', [secondId]);
    await pool.query(
      `INSERT INTO experience_visit_suggestions (experience_id, asked, reading, confidence, probabilities, model)
       SELECT e.id, ${askedSql('e')}, 'gone', 0.94, '{}', 'fixture' FROM experiences e WHERE e.id = $1`,
      [EBORACUM],
    );
    // Archaeology's question was raised on that reading.
    await pool.query('UPDATE experience_visit_questions SET asked_at = NOW() WHERE membership_id = $1', [membershipId]);
    await answerVisitQuestionUnderLock(EBORACUM, adminId, null, { decision: 'stands', membershipId, reasonCode: 'never-gone' });

    // The Monuments run read the place before that answer, and writes its question after it.
    await pool.query(
      "INSERT INTO experience_visit_questions (membership_id, witnesses, reading, confidence) VALUES ($1, '{formal}', 'gone', 0.94)",
      [secondId],
    );

    expect((await queue()).visitQuestions).toEqual([]);
    expect((await answerVisitQuestionUnderLock(EBORACUM, adminId, null, {
      decision: 'gone', membershipId: secondId, reasonCode: 'other',
    })).refusal).toMatchObject({ status: 409 });
    expect(await gone()).toBe(false);
  });

  it('is never kept or refused, by its card or by a batch, and nothing is written', async () => {
    expect((await answer('refuse')).refusal).toMatchObject({ status: 400 });
    expect(await answerRow(
      { experienceId: EBORACUM, userId: adminId, logRegionId: null, runId: null, membershipId }, 'visit-question', 'reject',
    )).toMatchObject({ refusal: { status: 400 } });
    expect(await state()).toMatchObject({ admission: 'admitted', pinned: false, answer: null });
  });

  it('is no longer asked once the place is gone another way', async () => {
    await answerStandingUnderLock(EBORACUM, adminId, null, {
      answer: 'gone', reasonCode: 'missing-from-rule', expected: { gone: false },
    });

    expect((await queue()).visitQuestions).toEqual([]);
    expect((await answerVisitQuestionUnderLock(EBORACUM, adminId, null, {
      decision: 'stands', membershipId, reasonCode: 'never-gone',
    })).refusal).toMatchObject({ status: 409 });
  });

  it("counts toward Jev's agreement: a gone answer agrees with the reading", async () => {
    const before = (await getJevUsage()).byQuestion.find((q) => q.question === 'visits')!;
    await answerVisitQuestionUnderLock(EBORACUM, adminId, null, { decision: 'gone', membershipId, reasonCode: 'other' });
    const after = (await getJevUsage()).byQuestion.find((q) => q.question === 'visits')!;

    expect([after.compared - before.compared, after.agreed - before.agreed]).toEqual([2, 2]);
  });
});
