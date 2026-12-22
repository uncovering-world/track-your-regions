/**
 * A request's read is cancelled by PostgreSQL at its time limit, and nothing
 * else is (ADR-0296): the limit belongs to the connection the pool hands over,
 * whichever way the read asks for one.
 */

import { afterAll, describe, expect, it, vi } from 'vitest';
import { inTransaction, pool } from './index.js';
import { asRequestRead, REQUEST_READ_LIMIT_MS } from './requestReads.js';

afterAll(async () => {
  await pool.end();
});

const LIMIT = `${REQUEST_READ_LIMIT_MS / 1000}s`;
const limitNow = async () => (await pool.query<{ statement_timeout: string }>('SHOW statement_timeout')).rows[0].statement_timeout;

describe('the time limit of a request\'s reads', () => {
  it('is on the connection of a request\'s read, asked for by a query, a client or a transaction', async () => {
    expect(await asRequestRead(limitNow)).toBe(LIMIT);
    expect(await asRequestRead(async () => {
      const client = await pool.connect();
      try {
        return (await client.query<{ statement_timeout: string }>('SHOW statement_timeout')).rows[0].statement_timeout;
      } finally {
        client.release();
      }
    })).toBe(LIMIT);
    expect(await asRequestRead(() => inTransaction(async client =>
      (await client.query<{ statement_timeout: string }>('SHOW statement_timeout')).rows[0].statement_timeout))).toBe(LIMIT);
  });

  it('is on no other connection, before a read, beside one or after it', async () => {
    expect(await limitNow()).toBe('0');
    const [inside, beside] = await Promise.all([asRequestRead(limitNow), limitNow()]);
    expect([inside, beside]).toEqual([LIMIT, '0']);
    let left: Promise<string> | undefined;
    await asRequestRead(async () => {
      left = new Promise(resolve => setTimeout(() => resolve(limitNow()), 20));
    });
    expect(await left).toBe('0');
  });
});

describe('an idle connection the server closes', () => {
  it('is replaced in either pool, and does not end the process', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pidNow = async () => (await pool.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    const closed = async (pid: number, closer: <T>(work: () => Promise<T>) => Promise<T>) => {
      logged.mockClear();
      await closer(() => pool.query('SELECT pg_terminate_backend($1)', [pid]));
      await vi.waitFor(() => expect(logged).toHaveBeenCalledWith(expect.stringContaining('idle database connection'), expect.any(String)));
    };
    const ofRead = await asRequestRead(pidNow);
    await closed(ofRead, work => work());
    expect(await asRequestRead(pidNow)).not.toBe(ofRead);

    const ofRest = await pidNow();
    await closed(ofRest, asRequestRead);
    expect(await pidNow()).not.toBe(ofRest);
    logged.mockRestore();
  });
});
