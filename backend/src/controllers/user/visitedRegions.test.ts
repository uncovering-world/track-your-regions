import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
}));
vi.mock('../../db/visitWriter.js', () => ({
  tickRegion: vi.fn(),
  removeVisits: vi.fn(),
  removedVisitsOf: vi.fn(),
}));

import { pool } from '../../db/index.js';
import { removedVisitsOf, removeVisits, tickRegion } from '../../db/visitWriter.js';
import { answer, routeAt } from '../../api/routeTesting.js';
import { userRoutes } from '../../routes/userRoutes.js';
import { UNMAPPED_REGION } from './visitedRegions.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedTick = vi.mocked(tickRegion);
const mockedRemove = vi.mocked(removeVisits);
const mockedRemoved = vi.mocked(removedVisitsOf);

/** The user routes these specs answer through (ADR-0071). */
const postVisitedRegion = routeAt(userRoutes, '/me/visited-regions/:regionId', 'post');
const deleteVisitedRegion = routeAt(userRoutes, '/me/visited-regions/:regionId', 'delete');
const readVisitStates = routeAt(userRoutes, '/me/visited-regions/by-world-view/:worldViewId', 'get');

const READER = { id: 5, role: 'user' } as Express.User;
const AT = new Date('2026-09-01T10:00:00Z');

function makeRes() {
  const res = { json: vi.fn(), status: vi.fn(), send: vi.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe("reading how a view's regions read visited", () => {
  it("asks the caller's own visits, and answers a tick only on a region the caller ticked", async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [
      { region_id: 1, how: 'counted', name: 'Italy', parent_region_id: 9, parts: 20, marked_at: null, notes: null, ticked: false },
      { region_id: 2, how: 'somewhere', name: 'Europe', parent_region_id: null, parts: 48, marked_at: AT, notes: 'around 2015', ticked: true },
    ] });
    const res = makeRes();

    await answer(readVisitStates, { params: { worldViewId: '5' }, user: READER }, res);

    expect(mockedQuery.mock.calls[0][1]).toEqual([READER.id, 5]);
    expect(res.json).toHaveBeenCalledWith([
      { region_id: 1, how: 'counted', name: 'Italy', parent_region_id: 9, parts: 20, tick: null },
      { region_id: 2, how: 'somewhere', name: 'Europe', parent_region_id: null, parts: 48, tick: { marked_at: AT.toISOString(), notes: 'around 2015' } },
    ]);
  });

  it('answers its own sentence when the database fails, never the driver text', async () => {
    mockedQuery.mockRejectedValueOnce(new Error('function covering_regions(integer[], integer) does not exist'));
    const res = makeRes();

    await answer(readVisitStates, { params: { worldViewId: '5' }, user: READER }, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to get visited regions' });
  });
});

describe('marking a region visited', () => {
  it('answers the visit it renewed, offering no date for a visit the traveller already had', async () => {
    mockedTick.mockResolvedValueOnce({ found: true, placeable: true, untickable: null, marked_at: AT, notes: 'Kazan', inserted: false });
    const res = makeRes();

    await answer(postVisitedRegion, { params: { regionId: '12' }, body: { notes: 'Kazan' }, user: READER }, res);

    expect(res.json).toHaveBeenCalledWith({ region_id: 12, marked_at: '2026-09-01T10:00:00.000Z', notes: 'Kazan', ticked: [] });
    expect(mockedTick).toHaveBeenCalledWith(5, 12, 'Kazan');
    expect(mockedQuery).not.toHaveBeenCalled();
  });

  it('answers a new tick with the region at its anchor, for the offer of a date: Toscana', async () => {
    const toscana = { visitOf: { of: 'region', id: 12 }, venueId: null, name: 'Toscana', longitude: 11.1, latitude: 43.4, stood: null };
    mockedTick.mockResolvedValueOnce({ found: true, placeable: true, untickable: null, marked_at: AT, notes: null, inserted: true });
    mockedQuery.mockResolvedValueOnce({ rows: [{ ticked: toscana }] });
    const res = makeRes();

    await answer(postVisitedRegion, { params: { regionId: '12' }, body: {}, user: READER }, res);

    expect(res.json).toHaveBeenCalledWith({ region_id: 12, marked_at: '2026-09-01T10:00:00.000Z', notes: null, ticked: [toscana] });
  });

  it('answers 404 for a region that is not there, not the failure sentence', async () => {
    mockedTick.mockResolvedValueOnce({ found: false, placeable: false, untickable: null, marked_at: null, notes: null, inserted: null });
    const res = makeRes();

    await answer(postVisitedRegion, { params: { regionId: '999' }, body: {}, user: READER }, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Region not found' });
  });

  it('refuses, in words, a region with neither a division nor an outline (ADR-0219 decision 3)', async () => {
    mockedTick.mockResolvedValueOnce({ found: true, placeable: false, untickable: null, marked_at: null, notes: null, inserted: null });
    const res = makeRes();

    await answer(postVisitedRegion, { params: { regionId: '40' }, body: {}, user: READER }, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ error: UNMAPPED_REGION });
  });

  it('answers its own sentence when the database fails, never the driver text', async () => {
    mockedTick.mockRejectedValueOnce(new Error('relation "user_visits" does not exist'));
    const res = makeRes();

    await answer(postVisitedRegion, { params: { regionId: '12' }, body: {}, user: READER }, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Failed to mark region as visited' });
  });

  it('names its region as its scope, so a hidden world view\'s region is ticked and named to an admin only (#2997)', () => {
    // The registry asks `scope` after the body and answers a hidden view's region the 404 of a missing one (`route.ts`).
    expect(postVisitedRegion.scope?.({ params: { regionId: 7385 }, query: undefined, body: {} })).toEqual({ regionId: 7385 });
  });
});

describe('taking a region visited mark away', () => {
  it('answers the visit it removed, with its trips, for its Undo', async () => {
    const removed = [{
      visitOf: { of: 'region' as const, id: 12 }, markedAt: null, notes: null, rating: null,
      trips: [{ year: 2015, month: null, day: null, venueId: null }],
    }];
    mockedRemove.mockResolvedValueOnce([{ taken_visits: 1 } as never]);
    mockedRemoved.mockReturnValueOnce(removed);
    const res = makeRes();

    await answer(deleteVisitedRegion, { params: { regionId: '12' }, user: READER }, res);

    expect(res.json).toHaveBeenCalledWith({ success: true, regionId: 12, removed });
    const [target, params] = mockedRemove.mock.calls[0];
    expect(target).toMatch(/v\.user_id = \$1 AND v\.region_id = \$2/);
    expect(params).toEqual([5, 12]);
  });

  it('answers no visit removed for a region that was not marked', async () => {
    mockedRemove.mockResolvedValueOnce([{ taken_visits: 0 } as never]);
    const res = makeRes();

    await answer(deleteVisitedRegion, { params: { regionId: '12' }, user: READER }, res);

    expect(res.json).toHaveBeenCalledWith({ success: true, regionId: 12, removed: [] });
    expect(mockedRemoved).not.toHaveBeenCalled();
  });
});

describe('which side of a place in two regions the traveller was on (#2892)', () => {
  const SIDES = routeAt(userRoutes, '/me/visited-regions/by-world-view/:worldViewId/sides', 'get');
  const SIDE = routeAt(userRoutes, '/me/visited-experiences/:experienceId/side', 'post');

  it('name the world view or the region they read, so a hidden world view answers 404 before any of it is read', () => {
    expect(SIDES.scope?.({ params: { worldViewId: 5 }, query: undefined, body: undefined })).toEqual({ worldViewId: 5 });
    expect(SIDE.scope?.({ params: { experienceId: 40698 }, query: undefined, body: { regionId: 7313 } })).toEqual({ regionId: 7313 });
  });
});
