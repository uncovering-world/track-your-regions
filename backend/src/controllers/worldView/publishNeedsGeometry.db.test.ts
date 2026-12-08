/**
 * A world view is made visible only once every region in it has something on
 * the map (#2631, ADR-0219 decision 7), against PostgreSQL: whether a region
 * holds bricks or an outline is `region_placeable()`'s answer, which no mocked
 * pool can give. And the Catalogue Checks see a visible view that loses a
 * region's ground afterwards.
 *
 * The fixture is a hidden view in the shape of the Wikivoyage one's West
 * Africa: Senegal holding its division, the Gambia with an outline of its own,
 * and Casamance under Senegal with neither, as most of that view's regions are.
 * Ids and names are the fixture's own, deleted before and after.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { Refusal } from '../../middleware/errorHandler.js';
import { regionGeometryAssertions } from '../admin/dataAssertions/regionGeometryAssertions.js';
import { updateWorldView } from './worldViewCrud.js';

const VIEW = 'Senegambia (publish fixture)';
const RENAMED = 'Senegambia Confederation (publish fixture)';
const SENEGAL_DIVISION = 99631;
/** The Gambia's ground, roughly. */
const GAMBIA = 'ST_Multi(ST_MakeEnvelope(-16.82, 13.06, -13.79, 13.83, 4326))';
/** Casamance's, roughly. */
const CASAMANCE = 'ST_Multi(ST_MakeEnvelope(-16.75, 12.33, -14.3, 13.06, 4326))';

let view = 0;
let casamance = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM world_views WHERE name = ANY($1::text[])', [[VIEW, RENAMED]]);
  await pool.query('DELETE FROM administrative_divisions WHERE id = $1', [SENEGAL_DIVISION]);
}

async function region(name: string, parent: number | null = null, geom: string | null = null): Promise<number> {
  return (await pool.query<{ id: number }>(
    `INSERT INTO regions (world_view_id, name, parent_region_id, geom)
     VALUES ($1, $2, $3, ${geom ?? 'NULL'}) RETURNING id`, [view, name, parent],
  )).rows[0].id;
}

const update = (body: { name?: string; isPublic?: boolean }) => updateWorldView({ params: { worldViewId: view }, body });

async function refusalOf(call: Promise<unknown>): Promise<Refusal> {
  const error = await call.then(() => null, (err: unknown) => err);
  expect(error).toBeInstanceOf(Refusal);
  return error as Refusal;
}

const isPublic = async () => (await pool.query<{ is_public: boolean }>(
  'SELECT is_public FROM world_views WHERE id = $1', [view],
)).rows[0].is_public;

beforeEach(async () => {
  await clear();
  await pool.query(`INSERT INTO administrative_divisions (id, name) VALUES ($1, 'Senegal (publish fixture)')`, [SENEGAL_DIVISION]);
  view = (await pool.query<{ id: number }>('INSERT INTO world_views (name) VALUES ($1) RETURNING id', [VIEW])).rows[0].id;
  const senegal = await region('Senegal');
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [senegal, SENEGAL_DIVISION]);
  await region('Gambia', null, GAMBIA);
  casamance = await region('Casamance', senegal);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('making a world view visible', () => {
  it('is refused while a region has neither bricks nor an outline, naming it, and the view stays hidden', async () => {
    const refusal = await refusalOf(update({ isPublic: true }));

    expect(refusal.statusCode).toBe(409);
    expect(refusal.body).toEqual({
      error: 'This world view cannot be made visible while 1 of its regions has nothing on the map.',
      code: 'regions-without-geometry',
      total: 1,
      regions: [{ id: casamance, name: 'Casamance' }],
    });
    expect(await isPublic()).toBe(false);
  });

  it('passes once that region has an outline', async () => {
    await pool.query(`UPDATE regions SET geom = ${CASAMANCE} WHERE id = $1`, [casamance]);

    expect((await update({ isPublic: true })).isPublic).toBe(true);
    expect(await isPublic()).toBe(true);
  });

  it('names the first fifty by name and counts the rest', async () => {
    for (let i = 0; i < 60; i++) await region(`Region ${String(i).padStart(2, '0')}`);

    const { body } = await refusalOf(update({ isPublic: true }));

    expect(body.total).toBe(61);
    const names = (body.regions as Array<{ name: string }>).map(r => r.name);
    expect(names).toHaveLength(50);
    expect(names[0]).toBe('Casamance');
    expect(names.slice(1, 3)).toEqual(['Region 00', 'Region 01']);
  });
});

describe('a world view already visible', () => {
  beforeEach(async () => {
    await pool.query('UPDATE world_views SET is_public = true WHERE id = $1', [view]);
  });

  it('is hidden whatever its regions hold', async () => {
    expect((await update({ isPublic: false })).isPublic).toBe(false);
  });

  it('takes a new name whatever its regions hold', async () => {
    expect((await update({ name: RENAMED })).name).toBe(RENAMED);
    expect(await isPublic()).toBe(true);
  });

  it('is reported by the Catalogue Checks, with the count and the regions', async () => {
    const rule = regionGeometryAssertions.find(a => a.id === 'public-view-region-without-geometry')!;
    const rows = (await pool.query<Record<string, unknown>>(rule.sql)).rows.filter(row => row.world_view_id === view);

    expect(rows).toEqual([{ world_view_id: view, world_view_name: VIEW, region_count: 1, sample_ids: String(casamance) }]);
    expect(rule.describe(rows[0])).toBe(`${VIEW}: 1 region has nothing on the map, among them region ${casamance}`);
  });

  it('is not reported once every region has something on the map, nor once hidden', async () => {
    const rule = regionGeometryAssertions.find(a => a.id === 'public-view-region-without-geometry')!;
    const reported = async () => (await pool.query<Record<string, unknown>>(rule.sql)).rows.some(row => row.world_view_id === view);

    await pool.query('UPDATE world_views SET is_public = false WHERE id = $1', [view]);
    expect(await reported()).toBe(false);
    await pool.query('UPDATE world_views SET is_public = true WHERE id = $1', [view]);
    expect(await reported()).toBe(true);
    await pool.query(`UPDATE regions SET geom = ${CASAMANCE} WHERE id = $1`, [casamance]);
    expect(await reported()).toBe(false);
  });
});
