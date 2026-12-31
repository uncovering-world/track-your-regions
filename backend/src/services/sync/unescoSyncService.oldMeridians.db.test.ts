import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./syncOrchestrator.js', async (actual) => ({ ...(await actual<typeof import('./syncOrchestrator.js')>()), orchestrateSync: vi.fn() }));
vi.mock('./fixtureSource.js', () => ({ readFixtureRecords: vi.fn() }));

import { pool } from '../../db/index.js';
import { COMPONENT_SOURCE_ID } from '../../db/membership.js';
import { readFixtureRecords } from './fixtureSource.js';
import type { SyncServiceConfig, SyncRunContext } from './syncContract.js';
import { orchestrateSync } from './syncOrchestrator.js';
import type { SyncProgress, UnescoApiRecord } from './types.js';
import { syncUnescoSites } from './unescoSyncService.js';

/**
 * The World Heritage run reads a longitude the list counts from Madrid from
 * Greenwich (#3894, ADR-0360), against PostgreSQL: four lines of the rock art
 * around Aldeaquemada as UNESCO gives them, over a base layer that holds the
 * land around the village alone.
 */

const SITE = '935874';
const VIEW = 'Old meridians fixture (base layer)';
const UID = 931300;

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE external_id = $1 OR external_id LIKE $1 || '-%')`, [SITE],
  );
  await pool.query('DELETE FROM regions WHERE world_view_id IN (SELECT id FROM world_views WHERE name = $1)', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE name = $1', [VIEW]);
  await pool.query('DELETE FROM administrative_divisions WHERE gadm_uid = $1', [UID]);
}

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await clear();
  const { rows: [view] } = await pool.query<{ id: number }>("INSERT INTO world_views (name, source_type) VALUES ($1, 'base_layer') RETURNING id", [VIEW]);
  const { rows: [division] } = await pool.query<{ id: number }>("INSERT INTO administrative_divisions (name, gadm_uid) VALUES ('ES', $1) RETURNING id", [UID]);
  const { rows: [region] } = await pool.query<{ id: number }>("INSERT INTO regions (world_view_id, name, is_leaf) VALUES ($1, 'ES', true) RETURNING id", [view.id]);
  await pool.query('INSERT INTO region_members (region_id, division_id) VALUES ($1, $2)', [region.id, division.id]);
  await pool.query('UPDATE regions SET geom = ST_Multi(ST_MakeEnvelope(-4, 38, -3, 39, 4326)) WHERE id = $1', [region.id]);
  await pool.query(
    `INSERT INTO attributions (pov_id, region_id, country_id)
     SELECT p.id, $1, c.id FROM points_of_view p, countries c WHERE p.key = 'gadm' AND c.key = 'ES'`, [region.id],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the World Heritage run', () => {
  it('writes a shelter given from Madrid by its village, and keeps what UNESCO gives', async () => {
    const line = (n: string, name: string, latitude: number, longitude: number) => ({ name, ref: `${SITE}-${n}`, latitude, longitude });
    const record: UnescoApiRecord = {
      id_no: SITE, name_en: 'Rock Art (meridians fixture)', category: 'Cultural', geo_point_2d: { lat: 38.39, lon: -3.38 },
      components_list: JSON.stringify([
        line('107', 'Poyo medio Cimbarra', 38.3891, -3.3761), line('105', 'Arroyo de martín Pérez', 38.387, -0.316),
        line('106', 'Poyo Inf. de la Cimbarra', 38.3883, -0.3192), line('108', 'Cueva de los mosquitos', 38.3862, -0.3137),
      ]),
    };
    vi.mocked(readFixtureRecords).mockResolvedValue([record]);
    await syncUnescoSites(null, {});
    const config = vi.mocked(orchestrateSync).mock.lastCall![0] as unknown as SyncServiceConfig<unknown>;
    const progress = { cancel: false, dryRun: false, status: 'processing', statusMessage: '', progress: 0, total: 1 } as SyncProgress;
    const { items } = await config.fetchItems(progress, []);
    const context = { dryRun: false, syncLogId: null, onLocationsChanged: () => undefined, withdrawalSkippedReason: null, lifetimes: new Map() } as SyncRunContext;
    for (const item of items) await config.processItem(item, progress, context);

    const { rows } = await pool.query(
      `SELECT rec.external_id AS ref, round(ST_X(e.location)::numeric, 4)::float8 AS lon, rec.reported_meridian AS meridian, rec.published_longitude AS published
         FROM source_records rec JOIN experiences e ON e.id = rec.experience_id
        WHERE rec.source_id = $1 AND rec.external_id LIKE $2 || '-%' ORDER BY 1`, [COMPONENT_SOURCE_ID, SITE],
    );
    expect(rows).toEqual([
      { ref: `${SITE}-105`, lon: -3.3719, meridian: 'Madrid', published: -0.316 },
      { ref: `${SITE}-106`, lon: -3.3687, meridian: 'Madrid', published: -0.3192 },
      { ref: `${SITE}-107`, lon: -3.3761, meridian: null, published: null },
      { ref: `${SITE}-108`, lon: -3.3742, meridian: 'Madrid', published: -0.3137 },
    ]);
    // The site's own record is anchored on a part by the village too: of the lines as given, the most central is in the sea.
    const site = await pool.query<{ lon: number }>(
      'SELECT ST_X(reported_location) AS lon FROM source_records WHERE external_id = $1 AND kind_id IS NOT NULL', [SITE],
    );
    expect(site.rows[0].lon).toBeLessThan(-3);
  });
});
