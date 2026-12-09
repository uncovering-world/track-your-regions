import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { publicArtSource } from './landmarkSyncService.js';
import { orchestrateSync, getSyncStatus } from './syncOrchestrator.js';
import type { SyncServiceConfig } from './syncContract.js';
import type { WikidataLandmark } from './types.js';

// The steps after the changeset that read outside services: none of them counts a place.
vi.mock('./visit/visitQuestions.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./visit/visitQuestions.js')>(),
  askVisitQuestions: vi.fn().mockResolvedValue(undefined),
}));

/**
 * A Public art run that writes a work's casts as places of their own counts
 * them as created (#2790), against PostgreSQL, through the run's own loop,
 * item outcome and closing line. Run 1184 on the development catalogue wrote
 * Maman's four casts, the Burghers of Calais' three and the Gates of Hell's
 * one and said "0 created". Here *Maman* (Q180887) is first read standing in
 * one place, then with two casts, Bilbao and Ottawa, then with the same two
 * again. The run reads nothing from Wikidata: its items are handed to it, and
 * it sweeps no admission, which would reach the rest of the source's rows.
 */

const PUBLIC_ART = 3;
const MAMAN = 'Q180887';
const BILBAO = { key: 'Q180887$7aa67150-4bde-58b7-c2eb-17ae6f3926e0', name: 'Bilbao', lat: 43.269189, lon: -2.932958 };
const OTTAWA = { key: 'Q180887$5d44f380-46f5-71f3-2b65-b66c2276b6ac', name: 'Ottawa', lat: 45.429333, lon: -75.697277 };
const IDS = [MAMAN, BILBAO.key, OTTAWA.key];
const runs: number[] = [];

const maman = (casts?: WikidataLandmark['casts']): WikidataLandmark => ({
  qid: MAMAN, label: 'Maman', description: 'sculpture by Louise Bourgeois', lat: 43.269189, lon: -2.932958,
  imageUrl: null, itemPictures: [], sitelinks: 30, type: 'sculpture',
  classes: ['Q860861'], artwork: true, articleUrl: null, website: null, ...(casts ? { casts } : {}),
});

/** Public art's run over the one item, with nothing gathered. */
function runOf(item: WikidataLandmark): SyncServiceConfig<WikidataLandmark> {
  const source = publicArtSource(PUBLIC_ART, () => Promise.reject(new Error('the spec hands the run its items')));
  return {
    ...source,
    fetchItems: () => Promise.resolve({ items: [item], fetchedCount: 1 }),
    recomputesMembership: false,
    lifetimeItem: undefined,
    countriesItem: undefined,
  };
}

/**
 * One run over the item: its closing line as its log row keeps it (placement
 * relabels the run's progress after it), the row's created count and its
 * created changeset rows.
 */
async function run(item: WikidataLandmark): Promise<{ line: string | null; created: number | null; rows: string[] }> {
  await orchestrateSync(runOf(item), null);
  const { logId } = getSyncStatus(PUBLIC_ART)!;
  runs.push(logId!);
  const log = await pool.query<{ status_message: string | null; total_created: number | null }>(
    'SELECT status_message, total_created FROM experience_sync_logs WHERE id = $1', [logId],
  );
  const rows = await pool.query<{ name_snapshot: string }>(
    `SELECT name_snapshot FROM experience_sync_changes WHERE sync_log_id = $1 AND change_type = 'created' ORDER BY name_snapshot`,
    [logId],
  );
  return { line: log.rows[0].status_message, created: log.rows[0].total_created, rows: rows.rows.map(row => row.name_snapshot) };
}

async function clear(): Promise<void> {
  // The work and its casts, each found by the id its record in Public art carries.
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE source_id = $1 AND external_id = ANY($2::text[]))',
    [PUBLIC_ART, IDS],
  );
}

beforeAll(clear);

afterAll(async () => {
  await clear();
  await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [runs]);
  await pool.end();
});

describe('a Public art run counts the casts it gives a place of their own (#2790)', () => {
  it('says "2 created" for a work whose two casts arrive, lists them, and "0 created" when they stand', async () => {
    // The work as the catalogue held it before its casts were named: one place, one point.
    expect((await run(maman())).line).toMatch(/^Complete[^:]*: 1 created, 0 updated/);

    const arrived = await run(maman([BILBAO, OTTAWA]));
    expect(arrived.line).toMatch(/^Complete[^:]*: 2 created \(casts of 1 work\), /);
    expect(arrived.created).toBe(2);
    expect(arrived.rows).toEqual(['Bilbao', 'Ottawa']);

    const again = await run(maman([BILBAO, OTTAWA]));
    expect(again.line).toMatch(/^Complete[^:]*: 0 created, /);
    expect(again.line).not.toMatch(/cast/);
    expect(again.created).toBe(0);
    expect(again.rows).toEqual([]);
  });
});
