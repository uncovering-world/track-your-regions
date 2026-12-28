/**
 * Every authenticated request marks its account seen (`markSeen`), and the
 * writes hold one connection at most: an open admin panel's took 19 of 20.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../db/index.js', () => ({ pool: { query: vi.fn() } }));

import { pool } from '../db/index.js';

const query = vi.mocked(pool.query) as unknown as ReturnType<typeof vi.fn>;
/** Ends the write that is under way. */
let endWrite: Array<{ done: () => void; fail: (error: Error) => void }> = [];
let seen: typeof import('./lastSeen.js');

const written = () => query.mock.calls.map(call => (call[1] as [number[]])[0]);
const settled = () => vi.advanceTimersByTimeAsync(0);

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  endWrite = [];
  query.mockReset();
  query.mockImplementation(() => new Promise((resolve, reject) => {
    endWrite.push({ done: () => resolve({ rows: [], rowCount: 1 }), fail: reject });
  }));
  seen = await import('./lastSeen.js');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('marking an account seen', () => {
  it('sends one write for fifty requests of one person while the disk holds it', async () => {
    for (let i = 0; i < 50; i += 1) seen.markSeen(7);
    await settled();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('UPDATE users SET last_seen_at'), [[7]]);
  });

  it('writes everybody who came meanwhile in one statement, once the last has ended', async () => {
    seen.markSeen(1);
    for (let id = 2; id <= 50; id += 1) seen.markSeen(id);
    await settled();
    expect(query).toHaveBeenCalledTimes(1);
    endWrite[0].done();
    await settled();
    expect(query).toHaveBeenCalledTimes(2);
    expect(written()[1]).toHaveLength(49);
  });

  it('writes a person again only after the interval', async () => {
    seen.markSeen(7);
    endWrite[0].done();
    await settled();
    await vi.advanceTimersByTimeAsync(seen.SEEN_EVERY_MS - 1);
    seen.markSeen(7);
    expect(query).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    seen.markSeen(7);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('asks again at the next request after a write that failed', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    seen.markSeen(7);
    endWrite[0].fail(new Error('timeout exceeded when trying to connect'));
    await settled();
    expect(said).toHaveBeenCalled();
    seen.markSeen(7);
    expect(written()).toEqual([[7], [7]]);
    said.mockRestore();
  });

  it('sends nothing in a read-only preview', () => {
    vi.stubEnv('PREVIEW_READ_ONLY', '1');
    seen.markSeen(7);
    expect(query).not.toHaveBeenCalled();
  });
});
