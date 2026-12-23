import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../db/index.js', () => ({ pool: db }));

import { refuseWhileCopiesStand } from './databaseCopies.js';

const standing = (...names: string[]) => db.query.mockResolvedValue({ rows: names.map(datname => ({ datname })) });

describe('a build beside the copies of the database (#3459)', () => {
  beforeEach(() => db.query.mockReset());

  it('is refused while the base or a branch\'s copy stands, naming each and the way out', async () => {
    standing('postgres', 'track_regions', 'track_regions_base', 'track_regions_copy_3365');
    await expect(refuseWhileCopiesStand()).rejects.toThrow(/stand: track_regions_base, track_regions_copy_3365\. .*rule-copy\.sh/);
  });

  it('goes on beside any other database', async () => {
    standing('postgres', 'track_regions', 'track_regions_test', 'track_regions_golden');
    await expect(refuseWhileCopiesStand()).resolves.toBeUndefined();
  });
});
