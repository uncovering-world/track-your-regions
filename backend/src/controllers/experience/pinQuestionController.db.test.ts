import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { admissionWhySql } from '../../db/membership.js';
import { pool } from '../../db/index.js';
import { reviewQueueQuerySchema } from '../../types/index.js';
import { answerPinQuestionUnderLock } from './pinQuestionController.js';
import { getReviewQueue } from './reviewQueueController.js';

/**
 * A curator's answer to a run that asked again about their admission pin
 * (#1367), executed against PostgreSQL: the question as the queue shows it,
 * and both answers under the place's lock.
 *
 * The fixture is Villa Farnesina as the development catalogue held it on
 * 2026-10-12: put back into Art Museums on 2026-08-08 over the rule's "probe:
 * site class villa", while the run of 2026-10-07 refuses it as "site, not a
 * venue: villa", named by Galatea. Ids are the fixture's own,
 * deleted before and after.
 */

const FARNESINA = 9530;
const QID = 'Q9530001';
const NAME = 'Villa Farnesina (pin fixture)';
const ANSWERED = why('site-not-venue', { classes: ['villa'] });
const ASKED = why('site-not-venue', { classes: ['villa'], namedBy: 'Galatea' });
const ADMIN = '00000000-0000-4000-8000-000000009530';

let adminId = 0;
let membershipId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [FARNESINA]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(12.4672, 41.8936), 4326))`,
    [FARNESINA, NAME],
  );
  membershipId = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curated_fields,
       admission_pin_verdict, admission_pin_code, admission_pin_evidence,
       admission_question_verdict, admission_question_code, admission_question_evidence, admission_questioned_at)
     SELECT $1, s.kind_id, s.id, $2, 'admitted', '{admission}', 'refused', $3, $4, 'refused', $5, $6, NOW()
       FROM experience_sources s WHERE s.name = 'Art Museums' RETURNING id`,
    [FARNESINA, QID, ANSWERED.code, JSON.stringify(ANSWERED.evidence), ASKED.code, JSON.stringify(ASKED.evidence)],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id, details)
     SELECT $1, $2, 'admission_overridden', m.id, m.kind_id, $4 FROM source_records m WHERE m.id = $3`,
    [FARNESINA, adminId, membershipId, JSON.stringify({ why: ANSWERED, note: 'Raphael’s frescoes are the point' })],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const membership = async () => (await pool.query<{
  admission: string; pinned: boolean; why: AdmissionWhy | null; pin_why: AdmissionWhy | null;
  admission_question_verdict: string | null;
}>(
  `SELECT admission, ('admission' = ANY(curated_fields)) AS pinned,
          ${admissionWhySql('source_records', 'admission')} AS why, ${admissionWhySql('source_records', 'admission_pin')} AS pin_why,
          admission_question_verdict
     FROM source_records WHERE id = $1`,
  [membershipId],
)).rows[0];

const answer = (decision: 'keep' | 'release', asked: { verdict: 'refused'; why: AdmissionWhy | null } = { verdict: 'refused', why: ASKED }) =>
  answerPinQuestionUnderLock(FARNESINA, adminId, null, { decision, membershipId, asked, note: 'read again' });

describe("a run's question about a pin, in the queue", () => {
  it("is one card naming the curator's answer, its note, and what the run says now", async () => {
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });

    expect(queue.order).toEqual([expect.objectContaining({ kind: 'pin-question', id: FARNESINA })]);
    expect(queue.pinQuestions).toEqual([expect.objectContaining({
      id: FARNESINA, membership_id: membershipId,
      pin_question: expect.objectContaining({
        answer: 'admitted', answeredWhy: ANSWERED, askedVerdict: 'refused', askedWhy: ASKED,
        note: 'Raphael’s frescoes are the point', systemNote: null, restated: false,
      }),
    })]);
  });

  it("says what the system recorded about an answer apart from the curator's words (#2195)", async () => {
    // A script answered on the curator's behalf (the unread batch answer's pins, read as a
    // list, ADR-0096) and recorded how: its sentence is the system's, never the curator's note.
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id, details)
       SELECT $1, $2, 'admission_overridden', m.id, m.kind_id, $4 FROM source_records m WHERE m.id = $3`,
      [FARNESINA, adminId, membershipId, JSON.stringify({
        why: ANSWERED, systemNote: 'kept when the batch answer of 14 September 2026 was read',
      })],
    );

    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });

    expect(queue.pinQuestions?.[0]?.pin_question).toMatchObject({
      note: null, systemNote: 'kept when the batch answer of 14 September 2026 was read',
    });
  });

  it('says when the run asks again in the words the curator answered over (#1370)', async () => {
    // A run started to ask again about the pins: the same refusal, its counts aside.
    await pool.query(
      `UPDATE source_records SET admission_pin_code = 'below-line', admission_pin_evidence = '{"sitelinks": 17}',
              admission_question_code = 'below-line', admission_question_evidence = '{"sitelinks": 19}' WHERE id = $1`,
      [membershipId],
    );
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    expect(queue.pinQuestions?.[0]?.pin_question).toMatchObject({ restated: true });
  });

  it('shows the real reason to a curator who answered over none (#3887)', async () => {
    const reason = why('no-famous-work', { works: ['Germania'], editions: [10], line: 22 });
    await pool.query(
      `UPDATE source_records SET admission_pin_code = 'not-in-run', admission_pin_evidence = '{}',
              admission_question_code = $2, admission_question_evidence = $3 WHERE id = $1`,
      [membershipId, reason.code, JSON.stringify(reason.evidence)],
    );
    const queue = await getReviewQueue({
      query: reviewQueueQuerySchema.parse({ q: NAME }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    expect(queue.pinQuestions?.[0]?.pin_question).toMatchObject({ restated: false, askedWhy: reason });
  });
});

describe("a curator's answer to it", () => {
  it('keeps the pin, which now answers what the run says', async () => {
    const outcome = await answer('keep');

    expect(outcome.result).toEqual({ experienceId: FARNESINA, membershipId, admission: 'admitted', pinned: true });
    expect(await membership()).toMatchObject({
      admission: 'admitted', pinned: true, pin_why: ASKED, admission_question_verdict: null,
    });
    const log = await pool.query(
      "SELECT record_id, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'admission_pin_kept'", [FARNESINA],
    );
    expect(log.rows[0]).toMatchObject({ record_id: membershipId, details: { why: ASKED, note: 'read again' } });
  });

  it("lets the rule decide: the run's refusal written in the pin's place", async () => {
    const outcome = await answer('release');

    expect(outcome.result).toMatchObject({ admission: 'refused', pinned: false });
    expect(await membership()).toMatchObject({
      admission: 'refused', pinned: false, why: ASKED, pin_why: null,
      admission_question_verdict: null,
    });
  });

  it('refuses an answer to a question the run has changed since the card was read', async () => {
    const outcome = await answer('keep', { verdict: 'refused', why: ANSWERED });

    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect((await membership()).admission_question_verdict).toBe('refused');
  });

  it('refuses a second answer, and writes nothing', async () => {
    await answer('keep');
    const second = await answer('release');

    expect(second.refusal).toMatchObject({ status: 409 });
    expect(await membership()).toMatchObject({ admission: 'admitted', pinned: true });
  });
});
