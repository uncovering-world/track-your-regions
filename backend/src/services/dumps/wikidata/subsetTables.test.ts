import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../../../db/index.js';
import { heldSubset } from './subsetTables.js';

const query = vi.mocked(pool.query);
const BUILD = { dump_date: '2026-12-07', swapped_at: new Date('2026-12-08T03:00:00Z'), rules: null };

describe('heldSubset', () => {
  beforeEach(() => query.mockReset());

  it('answers the build in place when its entities are held', async () => {
    query.mockResolvedValueOnce({ rows: [BUILD] } as never).mockResolvedValueOnce({ rows: [{ held: true }] } as never);
    expect(await heldSubset()).toMatchObject({ dumpDate: '2026-12-07' });
  });

  it('answers null where no subset was built, and asks nothing more', async () => {
    query.mockResolvedValueOnce({ rows: [] } as never);
    expect(await heldSubset()).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('answers null where a database crash emptied the entities while the build record stands', async () => {
    query.mockResolvedValueOnce({ rows: [BUILD] } as never).mockResolvedValueOnce({ rows: [{ held: false }] } as never);
    expect(await heldSubset()).toBeNull();
  });
});
