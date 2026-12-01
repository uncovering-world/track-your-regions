import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { heldPartAnsweredSql, recordHeldAnswers } from './heldDecisions.js';

/**
 * A held field of a point of a place that is no serial site is answered by the
 * point (#2650), against PostgreSQL. Maman as the Public art run left it on the
 * development catalogue: its casts are points of the place, all under the
 * place's own item as their reference, and the run proposed "Ottawa" as the
 * name of the one it held unnamed. Ids are the fixture's own, deleted before
 * and after.
 */

const MAMAN = 9985;
const ITEM = 'Q9985001';
const CURATOR = '00000000-0000-4000-8000-000000009985';
const PROPOSED = 'Ottawa';

let curator = 0;
let syncLog = 0;
let bilbao = 0;
let unnamed = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [MAMAN]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  if (syncLog) await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [syncLog]);
  syncLog = 0;
}

async function cast(name: string | null, lon: number, lat: number): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO experience_locations (experience_id, name, external_ref, location, curation_state)
     VALUES ($1, $2, $3, ST_SetSRID(ST_MakePoint($4, $5), 4326), 'auto') RETURNING id`,
    [MAMAN, name, ITEM, lon, lat],
  )).rows[0].id;
}

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number }>(
    `SELECT id FROM experience_sources WHERE name = 'Public art'`,
  )).rows[0];
  await pool.query(
    `INSERT INTO experiences (id, source_id, external_id, name, location)
     VALUES ($1, $2, $3, 'Maman (held fixture)', ST_SetSRID(ST_MakePoint(-2.9340, 43.2687), 4326))`,
    [MAMAN, source.id, ITEM],
  );
  bilbao = await cast('Bilbao', -2.9340, 43.2687);
  unnamed = await cast(null, -75.6972, 45.4290);
  curator = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  syncLog = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, completed_at) VALUES ($1, 'success', NOW()) RETURNING id`,
    [source.id],
  )).rows[0].id;
});

afterAll(async () => {
  await clear();
  await pool.end();
});

async function refuseName(name: string | null): Promise<void> {
  const client: PoolClient = await pool.connect();
  try {
    await recordHeldAnswers(client, MAMAN, curator, 'refused',
      [{ row: { kind: 'locations', ref: ITEM, name, field: 'name' }, value: PROPOSED }], syncLog);
  } finally {
    client.release();
  }
}

/** Whether the run's entry naming the cast `name`, proposing "Ottawa", is answered. */
async function answered(name: string | null): Promise<boolean> {
  return (await pool.query<{ answered: boolean }>(
    `SELECT ${heldPartAnsweredSql('$1::int', "'locations'", '$4::int', 'c', 'f')} AS answered
       FROM (SELECT $2::jsonb AS c, $3::jsonb AS f) entry`,
    [MAMAN, JSON.stringify({ item: { ref: ITEM, name } }),
      JSON.stringify({ field: 'name', old: null, new: PROPOSED, held: true }), syncLog],
  )).rows[0].answered;
}

describe("a held field of a place's point is answered by the point (#2650)", () => {
  it('asks about the unnamed cast, and stores the answer on that cast alone', async () => {
    expect(await answered(null)).toBe(false);

    await refuseName(null);

    const stored = await pool.query<{ location_id: number | null; record_id: number | null; treasure_id: number | null }>(
      'SELECT location_id, record_id, treasure_id FROM experience_held_decisions WHERE experience_id = $1', [MAMAN],
    );
    expect(stored.rows).toEqual([{ location_id: unnamed, record_id: null, treasure_id: null }]);
    expect(await answered(null)).toBe(true);
  });

  it('leaves the same proposal on the sibling cast under the same reference asked', async () => {
    await refuseName(null);

    expect(await answered('Bilbao')).toBe(false);
    await refuseName('Bilbao');
    const stored = await pool.query<{ location_id: number }>(
      'SELECT location_id FROM experience_held_decisions WHERE experience_id = $1 ORDER BY location_id', [MAMAN],
    );
    expect(stored.rows.map(row => row.location_id)).toEqual([bilbao, unnamed].sort((a, b) => a - b));
  });

  it('goes with the cast it is about', async () => {
    await refuseName(null);
    await pool.query('DELETE FROM experience_locations WHERE id = $1', [unnamed]);

    const stored = await pool.query('SELECT 1 FROM experience_held_decisions WHERE experience_id = $1', [MAMAN]);
    expect(stored.rows).toEqual([]);
  });
});
