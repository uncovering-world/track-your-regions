import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import type { SourcedDate, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import type { LifetimeView } from './lifetimeWrites.js';

/**
 * A membership's start a run no longer reads goes (#3133, ADR-0275), executed
 * against PostgreSQL: Monuments & memorials, the only kind that offers the
 * place, reads Mount Rushmore's dedication of 1941 as its start, then reads
 * it as built as a monument and reports no start. On a place readers see, the
 * question about 1941 closes and the record holds no view of the membership;
 * the start an unseen arrival wrote goes, before or after readers see the
 * place, and the membership follows the place from 1925. Ids are the fixture's own, deleted
 * before and after.
 */

const QID = 'Q9719102';

let monuments = 0;
let kindId = 0;
let logId = 0;
let wasGated: boolean | null = null;

const on = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate => ({
  year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest,
});
const open = (from: SourcedDate | null): SourcedPeriod => ({ from, ended: false, until: null, ending: null, what: null });

const BEGUN = [open(on(1925, { month: 3, day: 3 }))];
const DEDICATED = [open(on(1941, { month: 10, day: 31, property: 'P1619' }))];

const record = (): ExperienceUpsertParams => ({
  sourceId: monuments,
  externalId: QID,
  name: 'Mount Rushmore National Memorial',
  nameLocal: { en: 'Mount Rushmore National Memorial' },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: -103.4591,
  lat: 43.8791,
  imageUrl: null,
  metadata: { wikidataQid: QID },
});

/** One run's reading: the place from 1925, and the membership's own start where the run reads one, else none. */
const run = (membership: readonly SourcedPeriod[]) => {
  const view: LifetimeView = { place: { stood: BEGUN }, membership };
  return upsertExperienceRecord(record(), { syncLogId: logId, lifetimes: new Map([[QID, view]]) });
};

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = $1)', [QID]);
  if (logId) {
    await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [logId]);
    await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [logId]);
  }
}

const publish = (experienceId: number) => pool.query(
  `UPDATE source_records SET curation_state = 'verified', published_at = NOW() WHERE experience_id = $1 AND source_id = $2`,
  [experienceId, monuments],
);
/** The place's standing lists: the place's own (no kind) and the membership's own in the kind. */
const standing = async () => (await pool.query<{ kind: number | null; from_year: number | null }>(
  `SELECT p.kind_id AS kind, p.from_year FROM place_periods p JOIN source_records m ON m.experience_id = p.experience_id
    WHERE m.source_id = $2 AND m.external_id = $1 AND p.says = 'stood' ORDER BY p.kind_id NULLS FIRST, p.ordinal`,
  [QID, monuments],
)).rows;
/** The record's view of the membership's own standing. */
const membershipView = async () => (await pool.query<{ from_year: number | null }>(
  `SELECT rp.from_year FROM record_periods rp JOIN source_records m ON m.id = rp.record_id
    WHERE m.source_id = $1 AND m.external_id = $2 AND rp.of_membership ORDER BY rp.says, rp.ordinal`,
  [monuments, QID],
)).rows.map((row) => row.from_year);
/** Whether the membership's standing is asked of a curator. */
const membershipAsked = async () => (await pool.query(
  `SELECT 1 FROM record_period_questions q JOIN source_records m ON m.id = q.record_id
    WHERE m.source_id = $1 AND m.external_id = $2 AND q.of_membership AND q.asked_at IS NOT NULL`,
  [monuments, QID],
)).rowCount! > 0;

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number; requires_curation: boolean; kind_id: number }>(
    "SELECT id, requires_curation, kind_id FROM experience_sources WHERE name = 'Monuments & memorials'",
  )).rows[0];
  monuments = source.id;
  kindId = source.kind_id;
  wasGated ??= source.requires_curation;
  await pool.query('UPDATE experience_sources SET requires_curation = TRUE WHERE id = $1', [monuments]);
  logId = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
     VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [monuments],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  if (wasGated !== null) await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [monuments, wasGated]);
  await pool.end();
});

describe('a membership\'s start a run no longer reads goes (#3133, ADR-0275)', () => {
  it('closes the question on a place readers see, and leaves the record no view of the membership', async () => {
    const created = await run([]);
    await publish(created.experienceId);
    await run(DEDICATED);
    // Did Mount Rushmore become a memorial in 1941? Asked, and the place still stands from 1925 in its kind.
    expect(await membershipAsked()).toBe(true);
    expect(await membershipView()).toEqual([1941]);
    expect(await standing()).toEqual([{ kind: null, from_year: 1925 }]);

    await run([]);
    expect(await membershipAsked()).toBe(false);
    expect(await membershipView()).toEqual([]);
    expect(await standing()).toEqual([{ kind: null, from_year: 1925 }]);
  });

  it('takes back the start an unseen arrival wrote, so the membership follows the place from 1925', async () => {
    await run(DEDICATED);
    expect(await standing()).toEqual([{ kind: null, from_year: 1925 }, { kind: kindId, from_year: 1941 }]);

    const again = await run([]);
    expect(await standing()).toEqual([{ kind: null, from_year: 1925 }]);
    expect(await membershipView()).toEqual([]);
    expect(await membershipAsked()).toBe(false);
    expect(again.changeSet.changedFields.map((change) => [change.field, change.new])).toContainEqual(['stood-in-kind', null]);
  });

  it('takes back that start once readers see the place too, and asks nothing', async () => {
    const created = await run(DEDICATED);
    await publish(created.experienceId);
    expect(await standing()).toEqual([{ kind: null, from_year: 1925 }, { kind: kindId, from_year: 1941 }]);

    await run([]);
    expect(await membershipAsked()).toBe(false);
    expect(await standing()).toEqual([{ kind: null, from_year: 1925 }]);
    expect(await membershipView()).toEqual([]);
  });
});
