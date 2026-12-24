import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./syncOrchestrator.js', async (actual) => ({ ...(await actual<typeof import('./syncOrchestrator.js')>()), orchestrateSync: vi.fn() }));
vi.mock('./fixtureSource.js', () => ({ readFixtureRecords: vi.fn() }));
vi.mock('./partYears/pass.js', () => ({ datePartsOfExtendedSites: vi.fn() }));

import { pool } from '../../db/index.js';
import { readFixtureRecords } from './fixtureSource.js';
import { datePartsOfExtendedSites } from './partYears/pass.js';
import type { SyncServiceConfig, SyncRunContext } from './syncContract.js';
import { isCancellable, orchestrateSync } from './syncOrchestrator.js';
import type { PartYearsTally, SyncProgress, UnescoApiRecord } from './types.js';
import { syncUnescoSites } from './unescoSyncService.js';

/** The World Heritage run hands the years it read to the dating of the parts, its last step (#3562, ADR-0322). */

const dateParts = vi.mocked(datePartsOfExtendedSites);
const TALLY: PartYearsTally = { parts: 1, known: 1, unread: 0, unwritten: 0, why: null };

const record = (id: string, years: Partial<UnescoApiRecord>): UnescoApiRecord => ({
  id_no: id, name_en: `Site ${id}`, category: 'Cultural', geo_point_2d: { lat: 41, lon: 2 },
  components_list: JSON.stringify([
    { name: 'One', ref: `${id}-001`, latitude: 41, longitude: 2 }, { name: 'Two', ref: `${id}bis-002`, latitude: 41.1, longitude: 2 },
  ]), ...years,
});

/** A run of the source as its orchestrator would do it, and what its last step was told. */
async function run(records: UnescoApiRecord[], dryRun: boolean): Promise<SyncProgress> {
  vi.mocked(readFixtureRecords).mockResolvedValue(records);
  await syncUnescoSites(null, { dryRun });
  const config = vi.mocked(orchestrateSync).mock.lastCall![0] as unknown as SyncServiceConfig<unknown>;
  const progress = { cancel: false, dryRun, status: 'processing', statusMessage: '', progress: 1, total: 1 } as SyncProgress;
  const { items } = await config.fetchItems(progress, []);
  // The items are read as a preview, which writes nothing.
  const context = { dryRun: true, syncLogId: null, onLocationsChanged: () => undefined, withdrawalSkippedReason: null, lifetimes: new Map() } as SyncRunContext;
  for (const item of items) await config.processItem(item, progress, context);
  await config.lastStep?.(progress);
  return progress;
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  dateParts.mockReset().mockResolvedValue(TALLY);
});
afterAll(() => pool.end());

describe('the World Heritage run', () => {
  it('dates the parts by the years UNESCO decided on each site, and says what came of it', async () => {
    const progress = await run([
      record('935630', { date_inscribed: '1984', secondary_dates: '2005' }), record('935631', { date_inscribed: '1990', secondary_dates: null }),
    ], false);
    expect([...dateParts.mock.calls[0][0]]).toEqual([
      ['935630', { inscribed: 1984, later: [2005] }], ['935631', { inscribed: 1990, later: [] }],
    ]);
    expect(progress.partYears).toEqual(TALLY);
  });

  it('lets a Cancel stop the dating while it goes, and not after', async () => {
    vi.mocked(readFixtureRecords).mockResolvedValue([]);
    await syncUnescoSites(null, {});
    const config = vi.mocked(orchestrateSync).mock.lastCall![0];
    const progress = { cancel: false, dryRun: false, status: 'processing', progress: 1, total: 1 } as SyncProgress;
    dateParts.mockImplementation(async (_decisions, { isCancelled }) => {
      expect([isCancellable(progress), isCancelled!()]).toEqual([true, false]);
      progress.cancel = true;
      expect(isCancelled!()).toBe(true);
      return TALLY;
    });
    await config.lastStep!(progress);
    expect(dateParts).toHaveBeenCalledOnce();
    expect(isCancellable(progress)).toBe(false);
  });

  it('dates nothing in a preview', async () => {
    await run([record('935630', { date_inscribed: '1984', secondary_dates: '2005' })], true);
    expect(dateParts).not.toHaveBeenCalled();
  });
});
