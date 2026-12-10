/**
 * Every authenticated request marks its account seen (`updateUserLastSeen`),
 * but a read-only preview of a branch (#2966) sends no write at all: its pool
 * would refuse it, and the database would log every request's refusal.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/index.js', () => ({ pool: { query: vi.fn().mockResolvedValue({ rows: [], rowCount: 1 }) } }));

import { pool } from '../db/index.js';
import { updateUserLastSeen } from './authService.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.mocked(pool.query).mockClear();
});

describe('marking an account seen', () => {
  it('writes the time on an ordinary backend', async () => {
    await updateUserLastSeen(7);
    expect(pool.query).toHaveBeenCalledWith(expect.stringContaining('UPDATE users SET last_seen_at'), [7]);
  });

  it('sends nothing in a read-only preview', async () => {
    vi.stubEnv('PREVIEW_READ_ONLY', '1');
    await updateUserLastSeen(7);
    expect(pool.query).not.toHaveBeenCalled();
  });
});
