/**
 * The dry run of a class change around its two pools (#3095): it holds the
 * copies it reads for as long as it reads them, as the place pass does, and it
 * stops on a pool that was not read rather than report that nothing moved.
 * The pass's steps are mocked: what they compute is the run's own code, specced
 * beside it, and what is held here is the order around them.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const order: string[] = [];
const release = vi.fn(async () => { order.push('release'); });
const standings = vi.fn();
const poolOf = vi.fn();

vi.mock('../../../db/index.js', () => ({
  pool: {
    query: vi.fn(async (sql: string) => {
      order.push('query');
      return { rows: /experience_sources/.test(sql) ? [{ id: 4, name: 'Places of worship' }] : [] };
    }),
  },
}));
vi.mock('../../dumps/swapGuard.js', () => ({ holdCopiesForReading: vi.fn(async () => { order.push('hold'); return release; }) }));
vi.mock('../../dumps/wikidata/subsetTables.js', () => ({ latestSubset: vi.fn(async () => { order.push('subset'); return { dumpDate: '2026-12-07' }; }) }));
vi.mock('../subset/reader.js', () => ({ subsetOnlyDoor: vi.fn(() => vi.fn()) }));
vi.mock('../subset/entities.js', () => ({ termsOf: vi.fn(async () => new Map()) }));
vi.mock('../admission.js', () => ({ admittedExternalIds: vi.fn(async () => new Set<string>()) }));
vi.mock('./worldMemory.js', () => ({ readWorldMemory: vi.fn(async () => ({})) }));
vi.mock('./gather.js', () => ({
  gatherPlaces: vi.fn(async () => ({ shares: new Map() })),
  walkTrees: vi.fn(async () => new Map()),
  kindClasses: vi.fn(() => new Set<string>()),
  shareOf: vi.fn(() => ({ trees: {} })),
}));
vi.mock('./keptGather.js', () => ({ poolOf: (...args: unknown[]) => { order.push('pool'); return poolOf(...args); } }));
vi.mock('./placePass.js', () => ({
  passKinds: () => [{
    sourceIds: [4],
    share: { kind: { name: 'places of worship' }, admitted: async () => new Set<string>() },
    surroundings: () => [],
    cuts: () => [{ sourceId: 4, cut: { classes: () => new Set<string>(), standings } }],
  }],
  surroundingsPoolMembers: vi.fn(async () => ({ members: { classes: new Set(['Q16970']) }, groups: [] })),
}));

import { surroundingsDryRun } from './surroundingsDryRun.js';

// Members saved on the base that are this checkout's own: a change that moves nothing.
const SAME = { before: { dumpDate: '2026-12-07', classes: ['Q16970'], items: [], venues: [] }, changed: [] };
const READ = { rows: new Map([['Q5758383', {}], ['Q5047033', {}]]), around: new Map(), seconds: 1, year: '2025-12 to 2026-11' };

beforeEach(() => {
  order.length = 0;
  vi.clearAllMocks();
  standings.mockReturnValue(new Map([['Q5758383', { standing: 'in', why: { code: 'stays-surroundings', evidence: {} }, counted: true }]]));
});

describe('the dry run of a class change', () => {
  it('reports a change that moves nothing as nothing moved, both pools read under one hold of the copies', async () => {
    poolOf.mockResolvedValue(READ);
    const lines = await surroundingsDryRun(SAME, () => undefined);
    expect(lines).toContain('Records of other kinds: 0 leave, 0 enter.');
    expect(lines[0]).toBe('Pool without the change: 2 items, readers over 2025-12 to 2026-11');
    expect(standings).toHaveBeenCalledTimes(2);
    // Held before the subset is read, let go after the last question of the report.
    expect(order[0]).toBe('hold');
    expect(order.at(-1)).toBe('release');
    expect(order.filter((step) => step === 'pool')).toHaveLength(2);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('refuses members saved from another subset dump, before any pool, and lets the copies go', async () => {
    const elsewhere = { ...SAME, before: { ...SAME.before, dumpDate: '2026-11-30' } };
    await expect(surroundingsDryRun(elsewhere, () => undefined)).rejects.toThrow('read from the 2026-11-30 subset and this checkout reads the 2026-12-07 one');
    expect(poolOf).not.toHaveBeenCalled();
    expect(order.at(-1)).toBe('release');
  });

  it('stops on a pool that was not read, before any cut, and lets the copies go', async () => {
    poolOf.mockResolvedValue({ rows: new Map(), around: new Map(), seconds: 0, unread: 'No year of readers is folded' });
    await expect(surroundingsDryRun(SAME, () => undefined)).rejects.toThrow('The surroundings pool was not read, so the change cannot be measured: No year of readers is folded');
    expect(standings).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });
});
