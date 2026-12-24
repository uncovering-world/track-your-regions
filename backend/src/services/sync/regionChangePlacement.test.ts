/**
 * What a look at the changed world views does beside the database (#494,
 * ADR-0323): it never starts a second placement of a world view, a failure of
 * one keeps the others from nothing, and a failure of the look itself is
 * logged and thrown at nobody. Which world views wait, and for what, is
 * `regionChangePlacement.db.test.ts`'s.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const assignment = vi.hoisted(() => ({
  assignExperiencesToRegions: vi.fn(async (_worldView: number, _sourceId?: number): Promise<unknown> => undefined),
  isAssigning: vi.fn((_worldView: number) => false),
}));
vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('./regionAssignmentService.js', () => assignment);

import { pool } from '../../db/index.js';
import { placeChangedWorldViews } from './regionChangePlacement.js';

const query = pool.query as unknown as ReturnType<typeof vi.fn>;

/** Two changed world views, 5 and 6, that wait for nothing. */
const twoDue = async (sql: string) => {
  if (sql.includes('SELECT DISTINCT world_view_id')) return { rows: [{ world_view_id: 5 }, { world_view_id: 6 }] };
  if (sql.includes('WITH RECURSIVE cleared')) return { rows: [] };
  return { rows: [{ marked: true, editing: false, computing: false, outlined: true }] };
};

beforeEach(() => {
  vi.clearAllMocks();
  assignment.isAssigning.mockReturnValue(false);
  assignment.assignExperiencesToRegions.mockResolvedValue(undefined);
  query.mockImplementation(twoDue);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

const placed = () => assignment.assignExperiencesToRegions.mock.calls.map(([worldView, sourceId]) => [worldView, sourceId]);

describe('placeChangedWorldViews', () => {
  it('places every world view that waits for nothing, whole and never one source of it', async () => {
    await placeChangedWorldViews();
    expect(placed()).toEqual([[5, undefined], [6, undefined]]);
  });

  it('leaves one being placed already to that run, and says no error', async () => {
    assignment.isAssigning.mockImplementation(worldView => worldView === 5);
    await placeChangedWorldViews();
    expect(placed()).toEqual([[6, undefined]]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('goes on to the next where one fails, whose own run has said why', async () => {
    assignment.assignExperiencesToRegions.mockRejectedValueOnce(new Error('statement timeout'));
    await placeChangedWorldViews();
    expect(placed()).toEqual([[5, undefined], [6, undefined]]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('logs a look that failed and throws it at nobody', async () => {
    query.mockRejectedValue(new Error('connection refused'));
    await expect(placeChangedWorldViews()).resolves.toBeUndefined();
    expect(console.error).toHaveBeenCalledTimes(1);
  });
});
