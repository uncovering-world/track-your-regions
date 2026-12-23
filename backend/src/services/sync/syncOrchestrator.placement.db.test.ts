import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { publicArtSource } from './landmarkSyncService.js';
import { orchestrateSync, getSyncStatus } from './syncOrchestrator.js';
import type { SyncServiceConfig } from './syncContract.js';
import type { WikidataLandmark } from './types.js';

// The steps after the changeset that read outside services: none of them places anything.
vi.mock('./visit/visitQuestions.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./visit/visitQuestions.js')>(),
  askVisitQuestions: vi.fn().mockResolvedValue(undefined),
}));

/**
 * A run places each place in the write that moves it (#3351), against
 * PostgreSQL, through the run's own loop: a work whose region row cannot be
 * written is not written at all and is the run's one error, and the work beside
 * it stands in its regions with nothing left for a later step. The run reads
 * nothing outside: its items are handed to it, and it sweeps no admission.
 */

const PUBLIC_ART = 3;
const [VIEW, ROOT, WEST, EAST] = [98741, 98742, 98743, 98744];
const PLACED = 'Q99098741';
const REFUSED = 'Q99098742';

const work = (qid: string, label: string, lon: number): WikidataLandmark => ({
  qid, label, description: 'sculpture', lat: 50, lon,
  imageUrl: null, itemPictures: [], sitelinks: 30, type: 'sculpture',
  classes: ['Q860861'], artwork: true, articleUrl: null, website: null,
});

/** Public art's run over the items, with nothing gathered. */
function runOf(items: WikidataLandmark[]): SyncServiceConfig<WikidataLandmark> {
  const source = publicArtSource(PUBLIC_ART, () => Promise.reject(new Error('the spec hands the run its items')));
  return {
    ...source,
    fetchItems: () => Promise.resolve({ items, fetchedCount: items.length }),
    recomputesMembership: false,
    lifetimeItem: undefined,
  };
}

/** Each fixture place that stands, with its regions. */
const placesHeld = async () => (await pool.query<{ external_id: string; id: number; regions: number[] }>(
  `SELECT sr.external_id, sr.experience_id AS id,
          ARRAY(SELECT er.region_id FROM experience_regions er
                 WHERE er.experience_id = sr.experience_id AND er.region_id = ANY($2::int[]) ORDER BY 1) AS regions
     FROM source_records sr WHERE sr.source_id = $1 AND sr.external_id = ANY($3::text[]) ORDER BY 1`,
  [PUBLIC_ART, [ROOT, WEST, EAST], [PLACED, REFUSED]],
)).rows;

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1 AND external_id = ANY($2::text[]))',
    [PUBLIC_ART, [PLACED, REFUSED]],
  );
  await pool.query('DELETE FROM regions WHERE world_view_id = $1', [VIEW]);
  await pool.query('DELETE FROM world_views WHERE id = $1', [VIEW]);
}

beforeAll(async () => {
  await clear();
  await pool.query(`INSERT INTO world_views (id, name, is_default) VALUES ($1, 'Run placement fixture', false)`, [VIEW]);
  await pool.query(
    `INSERT INTO regions (id, world_view_id, name, parent_region_id, is_leaf, geom) VALUES
       ($1, $4, 'Both', NULL, false, NULL),
       ($2, $4, 'West', $1, true, ST_Multi(ST_MakeEnvelope(9.5, 49.5, 10.5, 50.5, 4326))),
       ($3, $4, 'East', $1, true, ST_Multi(ST_MakeEnvelope(10.5, 49.5, 11.5, 50.5, 4326)))`,
    [ROOT, WEST, EAST, VIEW],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a run whose item cannot be placed (#3351)', () => {
  it('writes neither the place nor its regions, counts one error, and keeps the place beside it', async () => {
    // The East row cannot be written: another writer's constraint, a full disk, a defect.
    await pool.query(`ALTER TABLE experience_regions ADD CONSTRAINT run_fixture_refuses CHECK (region_id <> ${EAST}) NOT VALID`);
    let logId: number | null = null;
    try {
      await orchestrateSync(runOf([work(REFUSED, 'In the east', 11), work(PLACED, 'In the west', 10)]), null);
      const status = getSyncStatus(PUBLIC_ART)!;
      logId = status.logId;
      const held = await placesHeld();

      expect(held.map(({ external_id, regions }) => [external_id, regions])).toEqual([[PLACED, [ROOT, WEST]]]);
      expect(status).toMatchObject({ status: 'complete', created: 1, errors: 1, moved: [held[0].id] });
      const log = (await pool.query(
        'SELECT status, total_created, total_errors, error_details FROM experience_sync_logs WHERE id = $1', [logId],
      )).rows[0];
      expect(log).toMatchObject({ status: 'partial', total_created: 1, total_errors: 1 });
      expect(log.error_details).toEqual([{ externalId: REFUSED, error: expect.stringContaining('run_fixture_refuses') }]);
    } finally {
      await pool.query('ALTER TABLE experience_regions DROP CONSTRAINT run_fixture_refuses');
      if (logId) await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [logId]);
    }
  });
});
