/**
 * How region assignment places a place: by its ground, in two statements of
 * the database (ADR-0197, ADR-0232 decision 5), in one transaction.
 *
 * `refresh_place_shape_regions()` writes where each place's coordinate,
 * outline, line, nearest leaf or kind records' points lie, and
 * `refresh_place_regions()` writes the places' rows from there. No point is
 * placed, so a point the source withdrew votes on nothing. A curator's manual
 * row is the refresh's to leave alone (`placeRegionsSchema.test.ts`).
 *
 * There is no database here, so the statements' order and scope are what is
 * pinned; what rows they write is `placeRegions.db.test.ts`'s.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: async (client: { query: (sql: string) => Promise<unknown> }) => {
    try {
      await client.query('ROLLBACK');
      return undefined;
    } catch (error) {
      return error as Error;
    }
  },
}));

import { pool } from '../../db/index.js';
import { MEMBERSHIPS } from '../../db/membership.js';
import {
  assignExperiencesToRegions, cancelAssignment, getAssignmentStatus, joinAssignment,
  regionsHoldingPoints,
} from './regionAssignmentService.js';
import { madeOfSql } from '../../db/placeWholes.js';

const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;

/**
 * A client that records what it is sent. `answer` may throw for a statement,
 * or run something between two steps, the way a cancel press lands.
 */
function fakeClient(answer: (sql: string) => void = () => {}) {
  const statements: string[] = [];
  const calls: { sql: string; params: unknown[] | undefined }[] = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      statements.push(sql);
      calls.push({ sql, params });
      answer(sql);
      return { rows: [], rowCount: 0 };
    }),
    release: vi.fn(),
  };
  return { client, statements, calls };
}

/** The statement's first words, enough to tell the rebuild's steps apart. */
const head = (sql: string) => sql.trim().split(/\s+/).slice(0, 2).join(' ');

describe('assignExperiencesToRegions', () => {
  beforeEach(() => {
    mockedConnect.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('leaves nothing where its own question says no, and places now where an admin pressed meanwhile', async () => {
    const own = async (press: () => void) => {
      const { client, statements } = fakeClient();
      mockedConnect.mockResolvedValue(client);
      await assignExperiencesToRegions(4343, undefined, async () => { press(); return false; });
      return statements.some(sql => /refresh_place_regions/.test(sql));
    };
    expect(joinAssignment(4343)).toBe(false);
    expect(await own(() => {})).toBe(false);
    expect(getAssignmentStatus(4343)).toBeNull();

    expect(await own(() => { expect(joinAssignment(4343)).toBe(true); })).toBe(true);
    expect(getAssignmentStatus(4343)?.status).toBe('complete');
  });

  it('starts a run of its own for a press while a run that is not due rolls back', async () => {
    let joined: boolean | undefined;
    const { client } = fakeClient(sql => { if (sql === 'ROLLBACK') joined = joinAssignment(4344); });
    mockedConnect.mockResolvedValue(client);
    await assignExperiencesToRegions(4344, undefined, async () => false);
    expect(joined).toBe(false);
  });

  it('narrows a source\'s rebuild to the places it has a membership on, and their parts', async () => {
    // Never the place's own source_id, which names only the source that first
    // brought the row (ADR-0084).
    const { client, calls } = fakeClient();
    mockedConnect.mockResolvedValue(client);

    await assignExperiencesToRegions(4242, 7);

    const places = madeOfSql(`ARRAY(SELECT experience_id FROM ${MEMBERSHIPS} WHERE source_id = $2)`);
    const ground = calls.find(c => /refresh_place_shape_regions/.test(c.sql));
    expect(ground?.sql).toContain(`refresh_place_shape_regions(${places}, $1)`);
    expect(ground?.params).toEqual([4242, 7]);
    expect(calls.find(c => /refresh_place_regions/.test(c.sql))?.sql).toContain(`refresh_place_regions(${places}, $1)`);
    // One source's places are not the view's: a change of its regions still waits.
    expect(calls.some(c => /region_change_marks/.test(c.sql))).toBe(false);
  });

  it('places and writes in one transaction on one client, and stamps the world view inside it', async () => {
    // Autocommit statements on the pool left a window between the clear and
    // the inserts: a restart in it left the world view without its automatic
    // assignments, and nothing said so (#1152).
    const { client, statements } = fakeClient();
    mockedConnect.mockResolvedValue(client);
    const poolQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
    poolQuery.mockClear();

    const progress = await assignExperiencesToRegions(4250);

    // Where every place's ground lies, where every other view lists a hand
    // placement, then every place's rows from there (`refresh_place_shape_regions()`,
    // `refresh_place_named_regions()`, `refresh_place_regions()`, ADR-0197,
    // ADR-0232 decision 5, ADR-0219 decision 7), every view's tree shared first (#2833).
    expect(statements.map(s => s.trim().split(/\s+/).slice(0, 3).join(' '))).toEqual([
      'BEGIN',
      'SELECT share_view_trees()',
      // The changes of regions it answers are read before the first outline (ADR-0323).
      'SELECT id FROM',
      'DELETE FROM region_change_marks',
      'SELECT refresh_place_shape_regions(NULL, $1)',
      'SELECT refresh_place_named_regions(NULL) AS',
      'SELECT refresh_place_regions(NULL, $1)',
      'UPDATE world_views SET',
      'COMMIT',
    ]);
    expect(poolQuery).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(client.release.mock.calls[0][0]).toBeUndefined();
    expect(progress.status).toBe('complete');
  });

  it('says each of its two steps in the log as it ends, and ends on step 2 of 2 (#1356)', async () => {
    const { client } = fakeClient();
    mockedConnect.mockResolvedValue(client);
    const logged = vi.spyOn(console, 'log').mockImplementation(() => {});

    const progress = await assignExperiencesToRegions(4249);

    const lines = logged.mock.calls.map(([line]) => String(line));
    expect(lines.filter(line => /World view 4249: Step \d of 2 done/.test(line))).toHaveLength(2);
    expect(lines.some(line => line.startsWith('[Region Assignment] World view 4249: Finished after'))).toBe(true);
    expect(progress.operation.progress.step).toMatchObject({ index: 2, count: 2 });
  });

  it('rolls back when a step throws, and says the assignments from before stand', async () => {
    const boom = new Error('canceling statement due to statement timeout');
    const { client, statements } = fakeClient((sql) => {
      if (/refresh_place_shape_regions/.test(sql)) throw boom;
    });
    mockedConnect.mockResolvedValue(client);

    await expect(assignExperiencesToRegions(4251)).rejects.toBe(boom);

    expect(statements.map(head)).toContain('ROLLBACK');
    expect(statements.map(head)).not.toContain('COMMIT');
    expect(statements.some(s => /UPDATE world_views/.test(s))).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(getAssignmentStatus(4251)).toMatchObject({
      status: 'failed',
      statusMessage: expect.stringContaining('the assignments from before stand'),
    });
  });

  it('destroys a client whose ROLLBACK failed too, rather than pooling it mid-transaction', async () => {
    const lost = new Error('Connection terminated unexpectedly');
    const { client } = fakeClient((sql) => {
      if (/^SELECT refresh_place_regions/.test(sql.trim()) || sql === 'ROLLBACK') throw lost;
    });
    mockedConnect.mockResolvedValue(client);

    await expect(assignExperiencesToRegions(4252)).rejects.toBe(lost);

    expect(client.release).toHaveBeenCalledWith(lost);
  });

  it('rolls back a cancel pressed during the last step, rather than committing after it was taken (#1356)', async () => {
    const { client, statements } = fakeClient((sql) => {
      if (/^SELECT refresh_place_regions/.test(sql.trim())) cancelAssignment(4254);
    });
    mockedConnect.mockResolvedValue(client);

    const progress = await assignExperiencesToRegions(4254);

    expect(progress.status).toBe('cancelled');
    expect(statements.map(head)).not.toContain('COMMIT');
    expect(statements.map(head).at(-1)).toBe('ROLLBACK');
  });

  it('rolls back a cancel that lands during the first step, and commits nothing', async () => {
    const { client, statements } = fakeClient((sql) => {
      if (/^SELECT refresh_place_shape_regions/.test(sql.trim())) cancelAssignment(4253);
    });
    mockedConnect.mockResolvedValue(client);

    const progress = await assignExperiencesToRegions(4253);

    expect(progress).toMatchObject({
      status: 'cancelled', statusMessage: 'Cancelled; the assignments from before stand.',
    });
    expect(statements.map(head)).toEqual([
      'BEGIN', 'SELECT share_view_trees()', 'SELECT id', 'DELETE FROM', 'SELECT refresh_place_shape_regions(NULL,',
      'SELECT refresh_place_named_regions(NULL)', 'ROLLBACK',
    ]);
    // The panel says the press was taken while the step in flight ends (#1356).
    expect(progress.operation.progress.cancelling).toBe(true);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});

describe('regionsHoldingPoints — where a proposed point would be placed (#2203)', () => {
  const poolQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
  beforeEach(() => poolQuery.mockReset());

  it('asks only the public world views with geometry, and names the smallest region first', async () => {
    poolQuery
      .mockResolvedValueOnce({ rows: [{ id: 5, name: 'Administrative' }] })
      .mockResolvedValueOnce({ rows: [{ point_id: 1, region_id: 40, region: 'Zanzan' }] });
    const placed = await regionsHoldingPoints([{ id: 1, lon: -3.758, lat: 9.077 }]);

    const [views] = poolQuery.mock.calls[0] as [string];
    // A hidden world view is never placed into, so its names cannot reach a card.
    expect(views).toMatch(/WHERE w\.is_public AND EXISTS \(SELECT 1 FROM regions r WHERE r\.world_view_id = w\.id AND r\.geom IS NOT NULL\)/);
    expect(poolQuery).toHaveBeenCalledTimes(2);
    const [sql, params] = poolQuery.mock.calls[1] as [string, unknown[]];
    // A point no leaf holds is held by its country and its continent: the country is named.
    // The rule placement places a coordinate by, asked of the point and nothing written.
    expect(sql).toContain('FROM point_regions(');
    expect(sql).toContain('ORDER BY h.point_id, r.geom_area_km2 NULLS LAST, r.id');
    expect(sql).not.toContain('INSERT');
    expect(params[0]).toBe(5);
    expect(placed).toEqual([{ pointId: 1, worldViewId: 5, worldView: 'Administrative', regionId: 40, region: 'Zanzan' }]);
  });

  it('asks nothing for no points', async () => {
    expect(await regionsHoldingPoints([])).toEqual([]);
    expect(poolQuery).not.toHaveBeenCalled();
  });
});
