import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('./experienceScope.js', () => ({ resolveExperienceScope: vi.fn() }));

import { pool } from '../../db/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { mayAnswerHeritage, openAnswerRefusal } from './heritageScope.js';

/**
 * Who may answer a run's reading against a corrected World Heritage fact
 * (#2648): Seville's criteria are answered within UNESCO's scope, as their
 * correction is, while its name stays any curator of the place's to answer.
 * The permission is resolved before the writer's transaction and applied
 * under its lock to the fields still open; that a batch answer is refused or
 * not by what is still claimed is the db spec's (`heritageCorrection.db.test.ts`).
 */

const query = pool.query as unknown as Mock;
const scope = resolveExperienceScope as unknown as Mock;

beforeEach(() => {
  query.mockReset();
  scope.mockReset();
});

describe('the permission to answer a World Heritage fact', () => {
  it('asks nothing of an answer that names no heritage field', async () => {
    expect(await mayAnswerHeritage(9786, 7, ['name', 'location'])).toBe(true);
    expect(query).not.toHaveBeenCalled();
    expect(scope).not.toHaveBeenCalled();
  });

  it('is the caller\'s scope over the place on UNESCO\'s source, for a whole-card answer too', async () => {
    query.mockResolvedValueOnce({ rows: [{ role: 'curator' }] });
    scope.mockResolvedValueOnce({ permitted: false, logRegionId: null });
    expect(await mayAnswerHeritage(9786, 7, 'all')).toBe(false);
    expect(scope).toHaveBeenCalledWith(7, 'curator', 9786, 1);

    query.mockResolvedValueOnce({ rows: [{ role: 'curator' }] });
    scope.mockResolvedValueOnce({ permitted: true, logRegionId: null });
    expect(await mayAnswerHeritage(9786, 7, ['heritage.danger'])).toBe(true);
  });

  it('is refused to a user who no longer exists', async () => {
    query.mockResolvedValueOnce({ rows: [] });
    expect(await mayAnswerHeritage(9786, 7, ['heritage.area'])).toBe(false);
    expect(scope).not.toHaveBeenCalled();
  });
});

describe('the fields an answer takes under the lock', () => {
  it('refuses an answer with nothing left open, as a conflict already answered', () => {
    expect(openAnswerRefusal([], true)).toEqual({ error: 'None of the requested fields is still an open conflict' });
  });

  it('refuses a heritage field still open to a caller without UNESCO\'s scope', () => {
    expect(openAnswerRefusal(['name', 'heritage.criteria'], false)).toEqual({
      status: 403, error: expect.stringContaining('UNESCO'),
    });
  });

  it('lets the place\'s other fields through whatever the UNESCO scope', () => {
    expect(openAnswerRefusal(['name'], false)).toBeUndefined();
    expect(openAnswerRefusal(['heritage.criteria'], true)).toBeUndefined();
  });
});
