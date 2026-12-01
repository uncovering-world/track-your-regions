import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { admissionAnsweredSql } from '../../db/membership.js';
import { handBackPinUnderLock, listAdmissionPins } from './admissionPinController.js';
import { answerAdmissionUnderLock } from './lifecycleController.js';

/**
 * A curator's admission pins, listed and handed back (#1369), executed against
 * PostgreSQL.
 *
 * Two pins as the development catalogue held them on 2026-10-12: Villa
 * Farnesina put back into Art Museums over the rule's "probe: site class
 * villa", and the British Museum kept out of it. Ids are the fixture's own,
 * deleted before and after.
 */

const FARNESINA = 9540;
const BRITISH = 9541;
const ADMIN = '00000000-0000-4000-8000-000000009540';

let adminId = 0;
const memberships: Record<number, number> = {};

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[FARNESINA, BRITISH]]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

/** Villa Farnesina, put back into Art Museums over "site, not a venue: villa". */
const VILLA = why('site-not-venue', { classes: ['villa'] });

async function pinned(id: number, name: string, admission: 'admitted' | 'refused', reason: AdmissionWhy): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     SELECT $1, s.id, $2, $3, ST_SetSRID(ST_MakePoint(12.47, 41.89), 4326) FROM experience_sources s WHERE s.name = 'Art Museums'`,
    [id, `Q${id}001`, name],
  );
  memberships[id] = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, admission_code, admission_evidence,
       curated_fields, admission_pin_verdict, admission_pin_code, admission_pin_evidence)
     SELECT $1, s.kind_id, s.id, $2, $3::text, CASE WHEN $3::text = 'refused' THEN $4::text END,
            CASE WHEN $3::text = 'refused' THEN $5::jsonb END, '{admission}', 'refused', $4::text, $5::jsonb
       FROM experience_sources s WHERE s.name = 'Art Museums' RETURNING id`,
    [id, `Q${id}001`, admission, reason.code, JSON.stringify(reason.evidence)],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id, details)
     SELECT $1, $2, $3, m.id, m.kind_id, $5 FROM source_records m WHERE m.id = $4`,
    [id, adminId, admission === 'admitted' ? 'admission_overridden' : 'admission_confirmed', memberships[id],
      JSON.stringify({ why: reason, note: `${name} note` })],
  );
}

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'Ada', 'admin') RETURNING id", [ADMIN],
  )).rows[0].id;
  await pinned(FARNESINA, 'Villa Farnesina (pin fixture)', 'admitted', VILLA);
  await pinned(BRITISH, 'British Museum (pin fixture)', 'refused', why('editorial', { note: 'British Museum' }));
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const caller = () => ({ id: adminId, role: 'admin' }) as Express.User;
const membership = async (id: number) => (await pool.query<{
  admission: string; pinned: boolean; answered: boolean; pin_code: string | null;
}>(
  `SELECT admission, ('admission' = ANY(curated_fields)) AS pinned, ${admissionAnsweredSql('m')} AS answered,
          admission_pin_code AS pin_code
     FROM source_records m WHERE id = $1`,
  [memberships[id]],
)).rows[0];

describe("a curator's admission pins", () => {
  it("lists one place's pin with who answered, when, against which reason, and the note", async () => {
    const { pins } = await listAdmissionPins({ query: { experienceId: FARNESINA }, caller: caller() });

    expect(pins).toEqual([expect.objectContaining({
      experienceId: FARNESINA, membershipId: memberships[FARNESINA], kindName: 'Art Museums', answer: 'admitted',
      answeredWhy: VILLA, note: 'Villa Farnesina (pin fixture) note', systemNote: null,
      curatorName: 'Ada', questioned: false,
    })]);
  });

  it("lists what the system recorded about an answer apart from the curator's words (#2195)", async () => {
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id, details)
       SELECT $1, $2, 'admission_overridden', m.id, m.kind_id, $4 FROM source_records m WHERE m.id = $3`,
      [FARNESINA, adminId, memberships[FARNESINA], JSON.stringify({
        why: VILLA,
        systemNote: 'kept when the batch answer of 14 September 2026 was read',
      })],
    );
    const { pins } = await listAdmissionPins({ query: { experienceId: FARNESINA }, caller: caller() });
    expect(pins[0]).toMatchObject({ note: null, systemNote: 'kept when the batch answer of 14 September 2026 was read' });
  });

  it('hands back a put-back: the claim off, the place still admitted until a run decides', async () => {
    const outcome = await handBackPinUnderLock(FARNESINA, adminId, null, { membershipId: memberships[FARNESINA] });

    expect(outcome.result).toEqual({ experienceId: FARNESINA, membershipId: memberships[FARNESINA], admission: 'admitted' });
    expect(await membership(FARNESINA)).toEqual({ admission: 'admitted', pinned: false, answered: false, pin_code: null });
    const log = await pool.query(
      "SELECT record_id, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'admission_pin_handed_back'",
      [FARNESINA],
    );
    expect(log.rows[0]).toMatchObject({ record_id: memberships[FARNESINA], details: { answer: 'admitted' } });
    expect((await listAdmissionPins({ query: { experienceId: FARNESINA }, caller: caller() })).pins).toEqual([]);
  });

  it('hands back a kept-out row: still refused, and answered, so it is not asked again until a run admits it', async () => {
    await handBackPinUnderLock(BRITISH, adminId, null, { membershipId: memberships[BRITISH] });

    expect(await membership(BRITISH)).toEqual({ admission: 'refused', pinned: false, answered: true, pin_code: null });
  });

  it("refuses to hand back a curator's own refusal of an arrival: it answered no rule, and the put-back is its way back", async () => {
    await pool.query(
      "UPDATE source_records SET admission_pin_verdict = 'admitted', admission_pin_code = NULL, admission_pin_evidence = NULL WHERE id = $1",
      [memberships[BRITISH]],
    );
    const { pins } = await listAdmissionPins({ query: { experienceId: BRITISH }, caller: caller() });
    const outcome = await handBackPinUnderLock(BRITISH, adminId, null, { membershipId: memberships[BRITISH] });

    expect(pins[0].canHandBack).toBe(false);
    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect((await membership(BRITISH)).pinned).toBe(true);
  });

  it("keeps the view a pin answered when a curator answers the row again: a put-back of their own refusal", async () => {
    await pool.query(
      `UPDATE source_records SET admission_pin_verdict = 'admitted', admission_pin_code = NULL, admission_pin_evidence = NULL,
              admission_code = 'curator', admission_evidence = NULL WHERE id = $1`,
      [memberships[BRITISH]],
    );
    const outcome = await answerAdmissionUnderLock(BRITISH, adminId, null, {
      decision: 'override', membershipId: memberships[BRITISH],
    });

    expect(outcome.refusal).toBeUndefined();
    const { pins } = await listAdmissionPins({ query: { experienceId: BRITISH }, caller: caller() });
    // The run had admitted it all along: the pin answers that, not the curator's own refusal.
    expect(pins[0]).toMatchObject({ answer: 'admitted', answeredWhy: null, canHandBack: true });
  });

  it('names the listing verdict that took a place out of its kind as the act the pin stands on', async () => {
    await pool.query(
      `INSERT INTO experience_curation_log (experience_id, curator_id, action, record_id, kind_id, details, created_at)
       SELECT $1, $2, 'marked_former', m.id, m.kind_id, $4, NOW() + interval '1 minute' FROM source_records m WHERE m.id = $3`,
      [BRITISH, adminId, memberships[BRITISH], JSON.stringify({ takenOutOfKind: true, note: 'gone from the list' })],
    );
    const { pins } = await listAdmissionPins({ query: { experienceId: BRITISH }, caller: caller() });

    expect(pins[0].note).toBe('gone from the list');
  });

  it('refuses to hand back a pin that is not there any more, and writes nothing', async () => {
    await handBackPinUnderLock(FARNESINA, adminId, null, { membershipId: memberships[FARNESINA] });
    const second = await handBackPinUnderLock(FARNESINA, adminId, null, { membershipId: memberships[FARNESINA] });

    expect(second.refusal).toMatchObject({ status: 409 });
    const log = await pool.query(
      "SELECT count(*)::int AS n FROM experience_curation_log WHERE experience_id = $1 AND action = 'admission_pin_handed_back'",
      [FARNESINA],
    );
    expect(log.rows[0].n).toBe(1);
  });
});
