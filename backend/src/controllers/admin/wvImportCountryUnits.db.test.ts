import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getCoverage } from './wvImportCoverageController.js';
import { resolveMatchScope } from './wvImportMatchScope.js';

/**
 * A country unit stands under nothing (#2982), so what lies beside it is read
 * from its continent: the region an uncovered country is offered, and the
 * countries a grouping of countries is matched among.
 *
 * The fixture is a small provider of its own: Belarus, which a region holds,
 * Lithuania on its continent and Bouvet Island on another, which none does.
 */

const ID = { belarus: 98311, lithuania: 98312, bouvet: 98313, minsk: 98314 };
const PIN = 'b'.repeat(64);
let worldViewId: number;
let belarusRegion: number;

const clear = async () => {
  await pool.query("DELETE FROM world_views WHERE name = 'Spec country units'");
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(ID)]);
  await pool.query('DELETE FROM division_providers WHERE pin = $1', [PIN]);
};

const created = async (sql: string, values: unknown[]) => (await pool.query<{ id: number }>(sql, values)).rows[0].id;

beforeAll(async () => {
  await clear();
  const provider = await created(
    `INSERT INTO division_providers (name, pin, read_on, label, licence)
     VALUES ('Spec units', $1, '2027-01-02', '1.0', 'None') RETURNING id`, [PIN]);
  const country = (id: number, name: string, key: string, continent: string) => pool.query(
    `INSERT INTO administrative_divisions (id, name, provider_id, provider_key, provider_level, provider_continent)
     VALUES ($1, $2, $3, $4, 0, $5)`, [id, name, provider, key, continent]);
  await country(ID.belarus, 'Belarus', 'BLR', 'Spec Europe');
  await country(ID.lithuania, 'Lithuania', 'LTU', 'Spec Europe');
  await country(ID.bouvet, 'Bouvet Island', 'BVT', 'Spec Antarctica');
  await pool.query(
    `INSERT INTO administrative_divisions (id, name, parent_id, provider_id, provider_key, provider_level)
     VALUES ($1, 'Minsk', $2, $3, 'BLR.5_1', 1)`, [ID.minsk, ID.belarus, provider]);
  worldViewId = await created(
    "INSERT INTO world_views (name, source_type) VALUES ('Spec country units', 'base_layer') RETURNING id", []);
  belarusRegion = await created("INSERT INTO regions (name, world_view_id) VALUES ('Belarus', $1) RETURNING id", [worldViewId]);
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [belarusRegion, ID.belarus]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a country with a region of its own', () => {
  it('is matched over its provinces, itself left out', async () => {
    const { countryIds, divisionIds } = await resolveMatchScope(new Set([ID.belarus]), new Set());

    expect(countryIds).toEqual([ID.belarus]);
    expect(divisionIds).toEqual([ID.minsk]);
  });
});

describe('a country no region holds yet', () => {
  it('is offered the region of a country of its continent, and of no other', async () => {
    const { gaps } = await getCoverage({ params: { worldViewId } });
    const suggestion = (id: number) => gaps.find(gap => gap.id === id)?.suggestion;

    expect(suggestion(ID.lithuania)).toMatchObject({ action: 'add_member', targetRegionId: belarusRegion });
    expect(suggestion(ID.bouvet)).toBeNull();
  });

  it('is among the divisions a grouping that holds its neighbour is matched over, and no province is', async () => {
    const { divisionIds } = await resolveMatchScope(new Set([ID.belarus]), new Set([ID.belarus]));

    expect(divisionIds).toEqual([ID.belarus, ID.lithuania]);
  });
});
