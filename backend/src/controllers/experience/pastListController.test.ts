import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));

import { pool } from '../../db/index.js';
import { routeAt } from '../../api/routeTesting.js';
import { userRoutes } from '../../routes/userRoutes.js';
import { getPastRegionCounts, getPastRegionList } from './pastListController.js';

/**
 * A region's lists as of a past year are the traveller's own read (#2653):
 * signed in, never stored by a cache, the year in the body of a POST and
 * bound as a parameter, never in the statement, the address or a refusal.
 * What the lists hold on a year is `pastLists.db.test.ts`'s.
 */

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const LIST = routeAt(userRoutes, '/me/past-lists/regions/:regionId', 'post');
const COUNTS = routeAt(userRoutes, '/me/past-lists/region-counts', 'post');
const TRAVELLER = { id: 5, role: 'user' } as Express.User;

beforeEach(() => {
  vi.resetAllMocks();
  mockedQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('world_view_name')) return { rows: [{ id: 7385, name: 'United Kingdom', world_view_name: 'Administrative' }] };
    if (sql.includes('AS total')) return { rows: [{ total: 0 }] };
    return { rows: [] };
  });
});

describe('the reads as of a past year', () => {
  it('are signed in, never stored by a cache, and take the year in a body', () => {
    for (const route of [LIST, COUNTS]) {
      expect([route.method, route.access, route.cache]).toEqual(['post', 'signed-in', 'no-store']);
      expect(route.path).not.toMatch(/year/);
      expect(route.query).toBeUndefined();
    }
  });

  it('name the region or the world view they read, so a hidden world view answers 404 as their GET twins do', () => {
    // The registry asks `scope` after the body and refuses a hidden world view
    // to anyone but an admin (`api/route.ts`, held on a real server by `route.test.ts`).
    expect(LIST.scope?.({ params: { regionId: 7385 }, query: undefined, body: { year: 1980 } })).toEqual({ regionId: 7385 });
    expect(COUNTS.scope?.({ params: undefined, query: undefined, body: { year: 1980, worldViewId: 5 } })).toEqual({ worldViewId: 5 });
  });

  it('take a year from 1900 to this one, and refuse others without repeating them', () => {
    const thisYear = new Date().getUTCFullYear();
    expect(LIST.body!.safeParse({ year: 1900 }).success).toBe(true);
    expect(LIST.body!.safeParse({ year: thisYear }).success).toBe(true);
    for (const year of [1899, thisYear + 1, 1980.5, '1980']) {
      const parsed = LIST.body!.safeParse({ year });
      expect(parsed.success).toBe(false);
      expect(JSON.stringify(parsed.error?.issues.map(issue => issue.message))).not.toContain(String(year));
    }
    expect(COUNTS.body!.safeParse({ year: 1980 }).success).toBe(false);
  });

  it('bind the year as a parameter of every statement that reads it, never in the statement', async () => {
    await getPastRegionList({
      params: { regionId: 7385 }, body: { year: 1987, includeChildren: true, limit: 100, offset: 0 }, caller: TRAVELLER,
    });
    await getPastRegionCounts({ body: { year: 1987, worldViewId: 5 } });

    const calls = mockedQuery.mock.calls as Array<[string, unknown[] | undefined]>;
    expect(calls.length).toBeGreaterThan(0);
    for (const [sql] of calls) expect(sql).not.toContain('1987');
    // The list, its count, both sections and the tree counts each carry it.
    expect(calls.filter(([, params]) => params?.includes(1987)).length).toBeGreaterThanOrEqual(5);
  });
});
