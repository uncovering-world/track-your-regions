/**
 * A run's row and the copies it reads, written as one transaction (#2415):
 * a failure between the two leaves no `running` row behind, and a client whose
 * ROLLBACK failed is never handed back to the pool, which would reuse it with
 * the transaction still open. `swapGuard.db.test.ts` holds the lock's order
 * against PostgreSQL.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({ query: vi.fn(), release: vi.fn() }));
vi.mock('../../db/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../db/index.js')>()),
  pool: { connect: vi.fn(async () => client), query: vi.fn() },
}));
const keeper = vi.hoisted(() => ({ latest: vi.fn() }));
vi.mock('./keepers.js', () => ({ keeperOf: () => keeper }));
const recorded = vi.hoisted(() => ({ newest: vi.fn() }));
vi.mock('./recordedChecksums.js', () => ({ newestRecordedCopies: recorded.newest }));

const { openRunLog } = await import('./runInputs.js');
const { HostBusy } = await import('./heavyJobs.js');

/** The statements the client was sent, by their first word. */
const sent = () => client.query.mock.calls.map(([sql]) => String(sql).trim().split(/\s+/)[0]);

beforeEach(() => {
  client.query.mockReset().mockResolvedValue({ rows: [] });
  client.release.mockReset();
  keeper.latest.mockReset().mockResolvedValue({ dumpDate: '2026-11-01' });
  recorded.newest.mockReset().mockResolvedValue({});
});

/** The copies the run's row was written with. */
const copiesWritten = (): Record<string, string> => {
  const update = client.query.mock.calls.find(([sql]) => String(sql).startsWith('UPDATE'))!;
  return JSON.parse(String((update[1] as unknown[])[1])) as Record<string, string>;
};

describe("a run's row and the copies it reads (#2415)", () => {
  it('writes both in one transaction and hands the client back', async () => {
    expect(await openRunLog(async () => 859)).toBe(859);
    // The lock, the heavy jobs at work, the row and its copies, the lock let go.
    expect(sent()).toEqual(['SELECT', 'SELECT', 'BEGIN', 'UPDATE', 'COMMIT', 'SELECT']);
    expect(client.release).toHaveBeenCalledWith(false);
  });

  it('writes no row while a heavy job works, and names the copy it builds (#3285)', async () => {
    client.query.mockImplementation(async (sql: string) => (String(sql).includes('FROM pg_locks')
      ? { rows: [{ class: '3285001', id: '12', name: 'osm-planet' }] }
      : { rows: [] }));
    const insert = vi.fn(async () => 859);
    const refused = await openRunLog(insert).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(HostBusy);
    expect((refused as Error).message).toBe('Waiting to start until the dump worker finishes: osm-planet (a build)');
    expect(insert).not.toHaveBeenCalled();
    expect(sent()).not.toContain('BEGIN');
    expect(client.release).toHaveBeenCalledWith(false);
  });

  it('rolls the row back when the copies cannot be read', async () => {
    keeper.latest.mockRejectedValue(new Error('the subset is being swapped'));
    await expect(openRunLog(async () => 859)).rejects.toThrow('the subset is being swapped');
    expect(sent()).toContain('ROLLBACK');
    expect(sent()).not.toContain('COMMIT');
    expect(client.release).toHaveBeenCalledWith(false);
  });

  it('discards a client whose ROLLBACK failed, with the rollback\'s own error', async () => {
    keeper.latest.mockRejectedValue(new Error('the subset is being swapped'));
    const refused = new Error('ROLLBACK refused');
    client.query.mockImplementation(async (sql: string) => {
      if (sql === 'ROLLBACK') throw refused;
      return { rows: [] };
    });
    await expect(openRunLog(async () => 859)).rejects.toThrow('the subset is being swapped');
    expect(client.release).toHaveBeenCalledWith(refused);
  });

  it('records a revision beside a dump date where the date alone does not tell two states apart', async () => {
    keeper.latest.mockResolvedValue({ dumpDate: '2026-10-01', revision: '59@2026-10-01×8,64@2026-11-01×4' });
    await openRunLog(async () => 859);
    const update = client.query.mock.calls.find(([sql]) => String(sql).startsWith('UPDATE'))!;
    expect(Object.values(JSON.parse(String((update[1] as unknown[])[1])))).toContain('2026-10-01#59@2026-10-01×8,64@2026-11-01×4');
  });

  it("names GADM's version and the day UNESCO's list was taken beside the kept copies, from their newest verified copy (#2075)", async () => {
    recorded.newest.mockResolvedValue({ 'gadm': '2022-07-16', 'unesco-whc001': '2026-12-08' });
    await openRunLog(async () => 859);
    expect(copiesWritten()).toMatchObject({ 'gadm': '2022-07-16', 'unesco-whc001': '2026-12-08', 'wikidata-entities': '2026-11-01' });
  });

  it('leaves out a file a reader takes whole while no verified copy of it is recorded, never a kept copy\'s date for it', async () => {
    await openRunLog(async () => 859);
    expect(copiesWritten()).not.toHaveProperty('gadm');
    expect(copiesWritten()).not.toHaveProperty('unesco-whc001');
  });
});
