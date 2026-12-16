import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The rebuild's connection, with the pool stood in for: a connection whose
 * advisory unlock failed still holds the session lock, so it is destroyed
 * rather than pooled, where a later rebuild on it would never wait.
 */

const client = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(async () => ({ rows: [{ stale: true }] })), connect: vi.fn(async () => client) },
  rollbackQuietly: vi.fn(async () => undefined),
}));

import { freshAdminKeys } from './reviewQueueKept.js';

const build = () => ({ sql: 'SELECT 1', params: [] });

beforeEach(() => {
  client.query.mockReset();
  client.release.mockReset();
});

describe('the rebuild of the kept keys', () => {
  it('returns the connection to the pool once it is unlocked', async () => {
    client.query.mockResolvedValue({ rows: [{ stale: true }] });
    await freshAdminKeys(build);
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it('destroys the connection whose unlock failed, since it still holds the lock', async () => {
    client.query.mockImplementation(async (sql: string) => {
      if (sql.includes('pg_advisory_unlock')) throw new Error('canceling statement due to user request');
      return { rows: [{ stale: true }] };
    });
    await freshAdminKeys(build);
    expect(client.release).toHaveBeenCalledWith(expect.any(Error));
  });
});
