/**
 * The base-layer leaf regions a place is in, by name, against PostgreSQL
 * (`placeLeafRegionNamesSql`, ADR-0232 decision 5): the Uffizi placed in
 * Toscana reads "Toscana" while the base-layer view's match review is open
 * and once it is closed (#2953), and a leaf of any other view is not named.
 */

import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from './index.js';
import { placeLeafRegionNamesSql } from './placeRegionNames.js';

const VIEW = 92953;
const OTHER_VIEW = 92954;
const TOSCANA = 929530;
const TUSCANY = 929540;
const UFFIZI = 929531;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = $1', [UFFIZI]);
  await pool.query('DELETE FROM regions WHERE world_view_id = ANY($1::int[])', [[VIEW, OTHER_VIEW]]);
  await pool.query('DELETE FROM world_views WHERE id = ANY($1::int[])', [[VIEW, OTHER_VIEW]]);
}

async function leafNames(): Promise<string[] | null> {
  const { rows } = await pool.query<{ names: string[] | null }>(`SELECT ${placeLeafRegionNamesSql('$1::int')} AS names`, [UFFIZI]);
  return rows[0].names;
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO world_views (id, name, is_default, source_type)
     VALUES ($1, 'Base layer fixture', false, 'base_layer'), ($2, 'Wikivoyage fixture', false, 'wikivoyage')`,
    [VIEW, OTHER_VIEW],
  );
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, is_leaf) VALUES ($1, $2, 'Toscana', true), ($3, $4, 'Tuscany', true)`,
    [TOSCANA, VIEW, TUSCANY, OTHER_VIEW],
  );
  await pool.query("INSERT INTO experiences (id, name) VALUES ($1, 'Uffizi')", [UFFIZI]);
  await pool.query(
    "INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'auto'), ($1, $3, 'auto')",
    [UFFIZI, TOSCANA, TUSCANY],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the base-layer leaf regions a place is in', () => {
  it('names the base layer\'s leaf while its match review is open, and no other view\'s', async () => {
    expect(await leafNames()).toEqual(['Toscana']);
  });

  it('still names it once the match review is closed (#2953)', async () => {
    await pool.query("UPDATE world_views SET source_type = 'base_layer_done' WHERE id = $1", [VIEW]);
    expect(await leafNames()).toEqual(['Toscana']);
  });
});
