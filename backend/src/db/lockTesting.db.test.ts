import { afterAll, expect, it, vi } from 'vitest';
import { pool } from './index.js';
import { whileHeld } from './lockTesting.js';

afterAll(async () => { await pool.end(); });

it('a held transaction that fails leaves no lock behind to hang the next statement', async () => {
  const held = whileHeld(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1176, 4)');
    throw new Error('the fixture failed');
  }, async () => {});
  await expect(held).rejects.toThrow('the fixture failed');
  await vi.waitFor(async () => {
    expect((await pool.query(`SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND classid = 1176 AND objid = 4`)).rowCount).toBe(0);
  }, { timeout: 2000 });
});
