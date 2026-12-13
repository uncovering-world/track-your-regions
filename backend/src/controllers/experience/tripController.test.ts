import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/visitWriter.js', () => ({ restoreVisits: vi.fn(async (_user: number, visits: unknown[]) => visits.length) }));
vi.mock('../../middleware/worldViewVisibility.js', () => ({ regionsVisibleToReaders: vi.fn() }));

import * as visitWriter from '../../db/visitWriter.js';
import { regionsVisibleToReaders } from '../../middleware/worldViewVisibility.js';
import { restoreVisits } from './tripController.js';

const mockedRestore = vi.mocked(visitWriter.restoreVisits);
const mockedVisible = vi.mocked(regionsVisibleToReaders);

/** Tuscany in the public view, a region of a hidden one, and the Colosseum, a place. */
const TUSCANY = 7385;
const HIDDEN = 928290;
const COLOSSEUM = 40698;
const removed = (of: 'region' | 'place', id: number) => ({ visitOf: { of, id }, markedAt: null, notes: null, rating: null, trips: [] });
const BODY = { visits: [removed('region', TUSCANY), removed('region', HIDDEN), removed('place', COLOSSEUM)] };

describe("an untick's Undo (#2997)", () => {
  beforeEach(() => {
    mockedRestore.mockClear();
    mockedVisible.mockReset();
    mockedVisible.mockImplementation(async ids => new Set(ids.filter(id => id !== HIDDEN)));
  });

  it("leaves out a region of a hidden world view for anyone but an admin, as a region that is gone", async () => {
    const answer = await restoreVisits({ body: BODY, caller: { id: 5, role: 'user' } as Express.User });
    expect(mockedRestore).toHaveBeenCalledWith(5, [removed('region', TUSCANY), removed('place', COLOSSEUM)]);
    expect(answer).toEqual({ success: true, restored: 2 });
    // The regions are asked in one statement, whatever their number.
    expect(mockedVisible.mock.calls).toEqual([[[TUSCANY, HIDDEN]]]);
  });

  it('puts back every visit for an admin, asking no view', async () => {
    await restoreVisits({ body: BODY, caller: { id: 1, role: 'admin' } as Express.User });
    expect(mockedRestore).toHaveBeenCalledWith(1, BODY.visits);
    expect(mockedVisible).not.toHaveBeenCalled();
  });
});
