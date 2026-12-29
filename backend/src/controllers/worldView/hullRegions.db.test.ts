import { afterAll, afterEach, beforeEach, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { WORLD_VIEW_COLUMNS_SQL, worldViewOf, type WorldViewRow } from './worldViewAnswerRows.js';

/**
 * Whether a world view has a region drawn as a hull is asked of the database, so a
 * mocked pool cannot say that the question is scoped to the view or reads the flag.
 * The fixture is two world views with one region each, Fiji drawn as a hull and Austria not.
 */
const WITH_A_HULL = 9320;
const WITHOUT = 9321;

const clear = () => pool.query('DELETE FROM world_views WHERE id = ANY($1)', [[WITH_A_HULL, WITHOUT]]);

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Islands fixture', false), ($2, 'Mainland fixture', false)`,
    [WITH_A_HULL, WITHOUT],
  );
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, is_leaf) VALUES (9322, $1, 'Fiji', true), (9323, $2, 'Austria', true)`,
    [WITH_A_HULL, WITHOUT],
  );
  // The flag is worked out as a region is inserted, and kept as it is set afterwards.
  await pool.query('UPDATE regions SET uses_hull = (id = 9322) WHERE id IN (9322, 9323)');
});
afterEach(clear);
afterAll(() => pool.end());

it('says of each world view whether it has a region drawn as a hull', async () => {
  const { rows } = await pool.query<WorldViewRow>(
    `SELECT ${WORLD_VIEW_COLUMNS_SQL} FROM world_views WHERE id = ANY($1) ORDER BY id`, [[WITH_A_HULL, WITHOUT]],
  );
  expect(rows.map(row => worldViewOf(row).hasHullRegions)).toEqual([true, false]);
});
