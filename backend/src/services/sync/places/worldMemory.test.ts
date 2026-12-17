/**
 * What a place source's world tier keeps from one run to the next (ADR-0175
 * decision 6): the readers' bars of its last live run that read a year, off
 * that run's pool and bars, and each membership's signals as the crowding step dated
 * them — the Kurobe Dam's 146,554 readers and three guides, read; a dam the
 * step ranked at zero before its first reading, not read.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../../db/index.js';
import { keepSurroundingsPool, keepWorldBars, readWorldMemory, yearMonths } from './worldMemory.js';

const query = pool.query as unknown as ReturnType<typeof vi.fn>;

beforeEach(() => query.mockReset());

describe('yearMonths', () => {
  it('reads a readership year as the first days of its first and last month', () => {
    expect(yearMonths('2025-10 to 2026-09')).toEqual(['2025-10-01', '2026-09-01']);
  });

  it('reads none where a run read no year, or wrote one in no shape it knows', () => {
    expect(yearMonths(undefined)).toEqual([null, null]);
    expect(yearMonths('2025-10')).toEqual([null, null]);
  });
});

describe('readWorldMemory', () => {
  it('takes each membership\'s signals where they were read, and none where only a placeholder zero stands', async () => {
    query
      .mockResolvedValueOnce({ rows: [{ log_id: 812, readers: 56_955, guided_readers: 13_757, year: '2025-10 to 2026-09' }] })
      .mockResolvedValueOnce({ rows: [
        // The Kurobe Dam, both signals read.
        { external_id: 'Q1208749', readers: 146_554, guide_editions: 3, readers_read: true, guides_read: true },
        // Erfurt's Krämerbrücke, measured only while no usage build was in place: its guides' zero is no reading.
        { external_id: 'Q896890', readers: 54_022, guide_editions: 0, readers_read: true, guides_read: false },
        // A dam read by a build and no year: its readers' zero is no reading.
        { external_id: 'Q9002253', readers: 0, guide_editions: 0, readers_read: false, guides_read: true },
      ] })
      .mockResolvedValueOnce({ rows: [
        // Bauman Street, in by the venues around it; a street in by its readers, whose evidence counts its cafés too.
        { external_id: 'Q1593247', admission_code: 'admitted-surroundings', admission_evidence: { by: ['venues'], radius: 150, neighbours: 805 } },
        { external_id: 'fixture-readers-street', admission_code: 'admitted-surroundings', admission_evidence: { by: ['readers'], radius: 150, venues: 5 } },
      ] })
      .mockResolvedValueOnce({ rows: [
        // A bridge the world bars refused, and a footbridge the surroundings cut did (#2650).
        { external_id: 'Q9870108', tier: 'world' }, { external_id: 'Q9870109', tier: 'surroundings' },
      ] });
    const memory = await readWorldMemory(8);
    expect(memory.bars).toEqual({ readers: 56_955, guidedReaders: 13_757, year: '2025-10 to 2026-09', logId: 812 });
    expect([...memory.readers]).toEqual([['Q1208749', 146_554], ['Q896890', 54_022]]);
    expect([...memory.guided]).toEqual([['Q1208749', true], ['Q9002253', false]]);
    // The last live run of the source with a readers' bar, never a preview's, named by the run that read it.
    expect(query.mock.calls[0][0]).toMatch(/l\.mode = 'live'/);
    expect(query.mock.calls[0][0]).toMatch(/COALESCE\(p\.readers_kept_from_sync_log_id, p\.sync_log_id\)/);
    expect(query.mock.calls[0][1]).toEqual([8]);
    expect(query.mock.calls[1][1]).toEqual([8]);
    // The places that last stood by the venue test (ADR-0192), read off the code and evidence each membership records.
    expect([...memory.venued!]).toEqual(['Q1593247']);
    expect(query.mock.calls[2][0]).toMatch(/m\.admission_code IN \('admitted-surroundings', 'stays-surroundings', 'kept-surroundings-unread'\)/);
    expect(query.mock.calls[2][0]).toMatch(/m\.tier = 'surroundings'/);
    // What the source holds refused, by the tier that last admitted it, for each tier to name again.
    expect(memory.refused).toEqual({ world: new Set(['Q9870108']), surroundings: new Set(['Q9870109']) });
    expect(query.mock.calls[3][0]).toMatch(/m\.admission = 'refused'/);
    expect(query.mock.calls[3][1]).toEqual([8]);
  });

  it('holds no bars where no run of the source read a year', async () => {
    query.mockResolvedValue({ rows: [] });
    expect(await readWorldMemory(8)).toEqual({
      bars: null, readers: new Map(), guided: new Map(), venued: new Set(), refused: { world: new Set(), surroundings: new Set() },
    });
  });
});

describe('keepWorldBars', () => {
  it('writes the pool and its bars as the run\'s own, and nowhere for a run with none', async () => {
    query.mockResolvedValue({ rows: [] });
    await keepWorldBars(901, { editions: 17, readers: 56_955, guidedReaders: 13_757, pool: 41_000, year: '2025-10 to 2026-09' });
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO experience_sync_pools/);
    expect(sql).toMatch(/INSERT INTO experience_sync_bars/);
    expect(params).toEqual([901, 41_000, '2025-10-01', '2026-09-01', null,
      ['editions', 'readers', 'guided_readers'], [17, 56_955, 13_757]]);
    query.mockClear();
    await keepWorldBars(null, { editions: 17, readers: null, guidedReaders: null, pool: 41_000 });
    expect(query).not.toHaveBeenCalled();
  });

  it('keeps the readers\' bars a run read no year for under the run that read them', async () => {
    query.mockResolvedValue({ rows: [] });
    await keepWorldBars(902, { editions: 18, readers: 56_955, guidedReaders: 13_757, pool: 40_800, year: '2025-10 to 2026-09', keptFrom: 812 });
    expect(query.mock.calls[0][1]).toEqual([902, 40_800, '2025-10-01', '2026-09-01', 812,
      ['editions', 'readers', 'guided_readers'], [18, 56_955, 13_757]]);
  });

  it('writes the editions bar alone where no readers\' bar was read or kept', async () => {
    query.mockResolvedValue({ rows: [] });
    await keepWorldBars(903, { editions: 18, readers: null, guidedReaders: null, pool: 40_800 });
    expect(query.mock.calls[0][1]).toEqual([903, 40_800, null, null, null, ['editions'], [18]]);
  });
});

describe('keepSurroundingsPool (#3095)', () => {
  // A pool of three items, its readers read over the year to 2026-11.
  const read = { rows: new Map(Array.from({ length: 3 }, (_, i) => [`Q${i + 1}`, {}])), around: new Map(), seconds: 1, year: '2025-12 to 2026-11' } as never;

  it('writes the pool the run measured its surroundings tier in as the run\'s own, its size and year, with no bar', async () => {
    query.mockResolvedValue({ rows: [] });
    await keepSurroundingsPool(904, read);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/INSERT INTO experience_sync_pools \(sync_log_id, tier, pool_size, readers_from, readers_until\)/);
    expect(sql).toMatch(/VALUES \(\$1, 'surroundings'/);
    expect(sql).not.toMatch(/experience_sync_bars/);
    expect(params).toEqual([904, 3, '2025-12-01', '2026-11-01']);
  });

  it('writes nothing for a run with no log, or where no pool was read', async () => {
    await keepSurroundingsPool(null, read);
    await keepSurroundingsPool(904, null);
    await keepSurroundingsPool(904, { rows: new Map(), around: new Map(), seconds: 0, unread: 'No year of readers is read' });
    expect(query).not.toHaveBeenCalled();
  });
});
