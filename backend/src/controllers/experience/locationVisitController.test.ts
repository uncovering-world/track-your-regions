import { beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { getExperienceVisitedStatus } from './locationVisitController.js';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));

beforeEach(() => vi.resetAllMocks());

describe('visited status of a place of several points (#2120)', () => {
  it('reads a site with one of its four parts visited as visited, point by point (ADR-0206)', async () => {
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: [1, 2, 3, 4].map(id => ({
      location_id: id, name: `Part ${id}`, ordinal: id, longitude: id, latitude: id, visited_place: true,
      visit_id: id === 1 ? id : null, marked_at: null, notes: null,
    })) } as never);

    const answer = await getExperienceVisitedStatus({ params: { id: 880 }, caller: { id: 7, role: 'user' } as Express.User });

    expect(answer).toMatchObject({ totalLocations: 4, visitedLocations: 1, visitedStatus: 'visited' });
    expect(answer.locations.map(location => location.isVisited)).toEqual([true, false, false, false]);
    // The classification must be selected, rather than supplied only by the mock,
    // and the state asked of the visit read's places, the place itself by `$1`.
    const sql = vi.mocked(pool.query).mock.calls[0][0] as string;
    expect(sql).toMatch(/^\s*WITH ticked AS MATERIALIZED[\s\S]*touched AS \(/);
    expect(sql).toMatch(/EXISTS \(SELECT 1 FROM touched WHERE touched\.place_id = \$1\) AS visited_place/);
  });

  it('reads a work cast more than once seen from the one cast ticked, each cast its own place (ADR-0232 decision 4)', async () => {
    // Maman: four casts, each a part with its own point, the one in Bilbao ticked.
    vi.mocked(pool.query).mockResolvedValueOnce({ rows: ['Bilbao', 'Ottawa', 'London', 'Minato'].map((name, i) => ({
      location_id: i + 1, name, ordinal: 0, longitude: i, latitude: i, visited_place: true,
      visit_id: i === 0 ? 9 : null, marked_at: null, notes: null,
    })) } as never);

    const answer = await getExperienceVisitedStatus({ params: { id: 1581 }, caller: { id: 7, role: 'user' } as Express.User });

    expect(answer).toMatchObject({ totalLocations: 4, visitedLocations: 1, visitedStatus: 'visited' });
    expect(answer.locations.map(location => location.isVisited)).toEqual([true, false, false, false]);
  });
});
