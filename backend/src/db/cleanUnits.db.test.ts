import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';

/**
 * An edition's leaves cleaned as one coverage (#2982, `clean_units()` in
 * `db/init/31-clean-units.sql`): ground two leaves both draw is one leaf's.
 *
 * The fixture is a strip of four leaves from west to east, each drawn 0.1 of a
 * degree into the next, as GADM's Benin and Togo both draw Koalou. Deleted after.
 */

const ID = [98401, 98402, 98403, 98404];
const PIN = 'c'.repeat(64);
let provider: number;

const clear = async () => {
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [ID]);
  await pool.query('DELETE FROM division_providers WHERE pin = $1', [PIN]);
};

beforeEach(async () => {
  await clear();
  provider = (await pool.query<{ id: number }>(
    `INSERT INTO division_providers (name, pin, read_on, label, licence)
     VALUES ('Spec cleaning', $1, '2027-01-02', '1.0', 'None') RETURNING id`, [PIN])).rows[0].id;
  // Each a degree wide and a degree high, and each but the last 0.1 wider than its place.
  await pool.query(
    `INSERT INTO administrative_divisions (id, name, provider_id, provider_key, provider_level, geom)
     SELECT id, 'Strip ' || n, $2, 'S' || n, 0,
            ST_Multi(ST_MakeEnvelope(n, 0, n + CASE WHEN n < 4 THEN 1.1 ELSE 1 END, 1, 4326))
       FROM unnest($1::int[]) WITH ORDINALITY u(id, n)`, [ID, provider]);
});

afterEach(clear);
afterAll(() => pool.end());

const clean = async (budget: number) =>
  (await pool.query<{ n: number }>('SELECT clean_units($1::smallint, $2) AS n', [provider, budget])).rows[0].n;

const ground = async () => (await pool.query<{ shared: number; whole: number; areas: number[]; srids: number[] }>(
  `SELECT (SELECT coalesce(sum(ST_Area(ST_Intersection(a.geom, b.geom))), 0) FROM administrative_divisions a
             JOIN administrative_divisions b ON b.id > a.id AND b.id = ANY($1) WHERE a.id = ANY($1))::float AS shared,
          round(ST_Area(ST_Union(geom))::numeric, 6)::float AS whole,
          array_agg(round(ST_Area(geom)::numeric, 6)::float ORDER BY id) AS areas,
          array_agg(DISTINCT ST_SRID(geom)) AS srids
     FROM administrative_divisions WHERE id = ANY($1)`, [ID])).rows[0];

describe('clean_units', () => {
  it('gives ground two leaves draw to one of them, and loses none', async () => {
    expect((await ground()).shared).toBeCloseTo(0.3);

    expect(await clean(4_000_000)).toBeGreaterThan(0);

    const after = await ground();
    expect(after.shared).toBe(0);
    expect(after.whole).toBe(4);
    expect(after.srids).toEqual([4326]);
  });

  // Each leaf is a window of its own here, so every overlap lies on a seam, and both leaves of one could keep it.
  it('gives shared ground to one leaf across the windows too', async () => {
    await clean(1);

    const after = await ground();
    expect(after.shared).toBe(0);
    expect(after.whole).toBe(4);
  });

  it('leaves a leaf its neighbour draws whole with its row and no shape', async () => {
    await pool.query(
      'UPDATE administrative_divisions SET geom = ST_Multi(ST_MakeEnvelope(3.4, 0.4, 3.6, 0.6, 4326)) WHERE id = $1', [ID[3]]);

    await clean(4_000_000);

    const { rows } = await pool.query<{ id: number; drawn: boolean }>(
      'SELECT id, geom IS NOT NULL AS drawn FROM administrative_divisions WHERE id = ANY($1) ORDER BY id', [ID]);
    expect(rows.map(({ drawn }) => drawn)).toEqual([true, true, true, false]);
  });

  it('states what it cleaned with, refuses a second cleaning and leaves its work tables empty', async () => {
    await clean(4_000_000);

    const { rows } = await pool.query('SELECT snap_deg, seam_reach_deg, geos FROM division_providers WHERE id = $1', [provider]);
    expect(rows[0]).toMatchObject({ snap_deg: 1e-7, seam_reach_deg: 1e-6, geos: expect.stringMatching(/^\d+\.\d+/) });
    await expect(clean(4_000_000)).rejects.toThrow(/is cleaned once/);
    const left = await pool.query<{ n: number }>(
      `SELECT ((SELECT count(*) FROM workbench.clean_leaves) + (SELECT count(*) FROM workbench.clean_pieces)
             + (SELECT count(*) FROM workbench.clean_neighbours))::int AS n`);
    expect(left.rows[0].n).toBe(0);
  });
});
