import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { buildBaseLayerTree } from './baseLayerImporter.js';
import { importTree } from './importer.js';
import { matchHierarchical } from './matcherHierarchicalPolicy.js';
import { createInitialProgress } from './types.js';

/**
 * Units as their provider publishes them, held by PostgreSQL (#2982): what a
 * row of the base layer may say of its provider, and the tree the base-layer
 * view is built from, with its continents as headings.
 *
 * The fixture is a small provider of its own: Belarus with Minsk Region and
 * Minsk City, which share a name, and Bouvet Island. Deleted after.
 */

const ID = { belarus: 98301, minskRegion: 98302, minskCity: 98303, bouvet: 98304, refused: 98305 };
const PIN = 'a'.repeat(64);
let provider: number;

const clear = async () => {
  await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [Object.values(ID)]);
  await pool.query('DELETE FROM division_providers WHERE pin = $1', [PIN]);
};

const edition = () => pool.query<{ id: number }>(
  `INSERT INTO division_providers (name, pin, read_on, label, licence) VALUES ('Spec units', $1, '2027-01-02', '1.0', 'None')
   RETURNING id`, [PIN]);

interface UnitRow { id: number; name: string; parent: number | null; key: string | null; level: number | null; continent: string | null }

const unit = ({ id, name, parent, key, level, continent }: UnitRow) => pool.query(
  `INSERT INTO administrative_divisions (id, name, parent_id, provider_id, provider_key, provider_level, provider_continent)
   VALUES ($1, $2, $3, $4, $5, $6, $7)`, [id, name, parent, key === null ? null : provider, key, level, continent]);

beforeAll(async () => {
  await clear();
  provider = (await edition()).rows[0].id;
  await unit({ id: ID.belarus, name: 'Belarus', parent: null, key: 'BLR', level: 0, continent: 'Spec Europe' });
  await unit({ id: ID.minskRegion, name: 'Minsk', parent: ID.belarus, key: 'BLR.5_1', level: 1, continent: null });
  await unit({ id: ID.minskCity, name: 'Minsk', parent: ID.belarus, key: 'BLR.7_1', level: 1, continent: null });
  await unit({ id: ID.bouvet, name: 'Bouvet Island', parent: null, key: 'BVT', level: 0, continent: 'Spec Antarctica' });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a unit and its provider', () => {
  const refused = (row: Partial<UnitRow>) =>
    unit({ id: ID.refused, name: 'Refused', parent: null, key: 'XXX', level: 0, continent: null, ...row });

  it('is one row per key of an edition', async () => {
    await expect(refused({ key: 'BLR' })).rejects.toThrow(/administrative_divisions_provider_key/);
  });

  it('states its key and its level together', async () => {
    await expect(refused({ level: null })).rejects.toThrow(/administrative_divisions_provider_check/);
  });

  it('stands at level 0 exactly where it has no parent', async () => {
    await expect(refused({ level: 1 })).rejects.toThrow(/administrative_divisions_provider_check/);
    await expect(refused({ level: 0, parent: ID.belarus })).rejects.toThrow(/administrative_divisions_provider_check/);
  });

  it('carries a continent on a country unit only', async () => {
    await expect(refused({ key: 'BLR.9_1', level: 1, parent: ID.belarus, continent: 'Spec Europe' }))
      .rejects.toThrow(/administrative_divisions_provider_continent_check/);
  });

  it('comes from an edition held once by its pin', async () => {
    await expect(edition()).rejects.toThrow(/division_providers_name_pin_key/);
  });
});

describe('the base-layer tree over country units', () => {
  const heading = async (name: string, maxDepth: number) =>
    (await buildBaseLayerTree({ maxDepth })).children.find(node => node.name === name);

  it('stands a country under its continent, and its two units named Minsk as one', async () => {
    expect(await heading('Spec Europe', 2)).toEqual({
      name: 'Spec Europe',
      children: [{ name: 'Belarus', children: [{ name: 'Minsk', children: [] }] }],
    });
  });

  it('counts the continent as the depth above a country', async () => {
    expect(await heading('Spec Europe', 1)).toEqual({ name: 'Spec Europe', children: [{ name: 'Belarus', children: [] }] });
  });
});

describe('the base-layer view over country units', () => {
  it('leaves no unit of a country out: the region Minsk holds the region and the city', async () => {
    const progress = createInitialProgress();
    const worldViewId = await importTree(await buildBaseLayerTree({ maxDepth: 2 }), 'Spec base layer', progress, { sourceType: 'base_layer' });
    try {
      await matchHierarchical(worldViewId, progress);
      const { rows } = await pool.query<{ name: string; held: string[]; match_status: string }>(
        `SELECT r.name, s.match_status, array_agg(d.provider_key ORDER BY d.id) FILTER (WHERE d.id IS NOT NULL) AS held
           FROM regions r
           JOIN region_import_state s ON s.region_id = r.id
           LEFT JOIN region_members m ON m.region_id = r.id
           LEFT JOIN administrative_divisions d ON d.id = m.division_id
          WHERE r.world_view_id = $1 AND r.name = ANY($2::text[])
          GROUP BY r.id, r.name, s.match_status ORDER BY r.name`,
        [worldViewId, ['Belarus', 'Minsk', 'Spec Europe']]);
      expect(rows).toEqual([
        { name: 'Belarus', match_status: 'auto_matched', held: ['BLR'] },
        { name: 'Minsk', match_status: 'auto_matched', held: ['BLR.5_1', 'BLR.7_1'] },
        { name: 'Spec Europe', match_status: 'children_matched', held: null },
      ]);
    } finally {
      await pool.query('DELETE FROM world_views WHERE id = $1', [worldViewId]);
    }
  });
});
