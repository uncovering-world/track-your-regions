/**
 * The smoke fixture writes rows a live database keeps, so what it must never
 * do matters as much as what it writes: never touch a database whose name does
 * not say `test`, never leave half a fixture behind. These pin the guard, the
 * one transaction on one client that every row goes through, and the order
 * the rows go in — the deletes before the inserts, the region before its
 * geometry, so the trigger and not the seed fills the derived columns.
 *
 * What each row means for the product is asserted by the smoke specs
 * themselves, against a real database.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  rollbackQuietly: vi.fn(async () => undefined),
}));
vi.mock('../../services/authService.js', () => ({
  hashPassword: vi.fn(async () => '$2a$10$hash'),
}));

import { pool, rollbackQuietly } from '../index.js';
import { E2E_ADMIN, E2E_CURATOR, E2E_REGION_ID, E2E_TRAVELLER, E2E_WORLD_VIEW_ID, seedE2eFixture } from './e2eFixture.js';

const mockedPoolQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedConnect = pool.connect as unknown as ReturnType<typeof vi.fn>;
const mockedRollback = rollbackQuietly as unknown as ReturnType<typeof vi.fn>;

type Call = [string, unknown[] | undefined];

/** A client that answers the three reads the seed makes and swallows the rest. */
function makeClient(sources: Array<{ id: number; kind_id: number }>) {
  const client = { query: vi.fn(), release: vi.fn() };
  client.query.mockImplementation(async (sql: string) => {
    if (/FROM experience_sources/.test(sql)) return { rows: sources };
    if (/INSERT INTO users/.test(sql)) return { rows: [{ id: 5 }] };
    return { rows: [] };
  });
  mockedConnect.mockResolvedValue(client);
  return client;
}

const calls = (client: { query: ReturnType<typeof vi.fn> }) => client.query.mock.calls as Call[];
const indexOf = (client: { query: ReturnType<typeof vi.fn> }, pattern: RegExp) =>
  calls(client).findIndex(([sql]) => pattern.test(sql));

beforeEach(() => {
  mockedPoolQuery.mockReset();
  mockedConnect.mockReset();
  mockedRollback.mockReset().mockResolvedValue(undefined);
  vi.stubEnv('DB_NAME', 'track_regions_test');
});

describe('seedE2eFixture', () => {
  it('refuses a database whose name does not say test, before touching the pool', async () => {
    vi.stubEnv('DB_NAME', 'track_regions');

    await expect(seedE2eFixture()).rejects.toThrow(/Refusing to seed "track_regions"/);

    expect(mockedConnect).not.toHaveBeenCalled();
    expect(mockedPoolQuery).not.toHaveBeenCalled();
  });

  it('writes every row inside one transaction on one client', async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);

    await seedE2eFixture();

    const sqls = calls(client).map(([sql]) => sql);
    expect(sqls[0]).toBe('BEGIN');
    expect(sqls.at(-1)).toBe('COMMIT');
    expect(mockedPoolQuery).not.toHaveBeenCalled();
    expect(client.release).toHaveBeenCalledWith(undefined);
  });

  it('drops its own rows first, then seeds the region before its geometry', async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);

    await seedE2eFixture();

    const deleteExperiences = indexOf(client, /^DELETE FROM experiences WHERE id = ANY\(\$1::int\[\]\)/);
    const deleteWorldView = indexOf(client, /^DELETE FROM world_views WHERE id = \$1/);
    const deleteCurator = indexOf(client, /^DELETE FROM users WHERE email = ANY\(\$1::text\[\]\)/);
    const insertRegion = indexOf(client, /INSERT INTO regions \(id, world_view_id, name\)/);
    const regionGeom = indexOf(client, /UPDATE regions SET geom = ST_GeomFromText\(\$1, 4326\)/);
    const firstPlace = indexOf(client, /INSERT INTO experiences \(/);

    expect(calls(client)[deleteExperiences][1]).toEqual([[9001, 9002, 9003, 9006, 9004, 9005]]);
    expect(calls(client)[deleteWorldView][1]).toEqual([E2E_WORLD_VIEW_ID]);
    expect(calls(client)[deleteCurator][1]).toEqual([[E2E_CURATOR.email, E2E_TRAVELLER.email]]);
    expect(Math.max(deleteExperiences, deleteWorldView, deleteCurator)).toBeLessThan(insertRegion);
    expect(insertRegion).toBeLessThan(regionGeom);
    expect(regionGeom).toBeLessThan(firstPlace);
    expect(calls(client)[regionGeom][1]?.[1]).toBe(E2E_REGION_ID);
  });

  it('deletes the last seed’s admin only once the new one stands', async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);
    const swallow = client.query.getMockImplementation()!;
    client.query.mockImplementation(async (sql: string) => (/^UPDATE users SET email = NULL/.test(sql) ? { rows: [{ id: 3 }] } : swallow(sql)));

    await seedE2eFixture();

    const deleted = indexOf(client, /^DELETE FROM users WHERE id = ANY/);
    const newAdmin = calls(client).findIndex(([sql, params]) => /INSERT INTO users/.test(sql) && params?.includes(E2E_ADMIN.email));
    expect(calls(client)[deleted][1]).toEqual([[3]]);
    expect(newAdmin).toBeGreaterThan(-1);
    expect(deleted).toBeGreaterThan(newAdmin);
  });

  it('publishes the four visible places and holds the two arrivals for the curator', async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);

    await seedE2eFixture();

    const memberships = calls(client)
      .filter(([sql]) => /INSERT INTO source_records\s*\(experience_id, kind_id/.test(sql))
      .map(([, params]) => [params?.[0], params?.[3], params?.[4], params?.[5] instanceof Date]);
    // Each under the id its place was written with, which is what a run would
    // find it by (ADR-0084).
    expect(memberships).toEqual([
      [9001, '9001', 'auto', true],
      [9002, '9002', 'auto', true],
      [9003, '9003', 'auto', true],
      [9006, '9006', 'auto', true],
      [9004, 'Q9004001', 'pending', false],
      [9005, 'Q9005001', 'pending', false],
    ]);

    // Every place is placed in the fixture's world view by its coordinate, as
    // placement places it (ADR-0232 decision 5).
    const grounds = calls(client).filter(([sql]) => /refresh_place_shape_regions/.test(sql));
    // The last call places the serial sites again with the parts the run made
    // of them (none here, where the client answers no part).
    const SITES = [9001, 9002, 9003, 9006];
    expect(grounds.map(([, params]) => params?.[0])).toEqual([9001, 9002, 9003, 9006, 9004, 9005, SITES]);
    expect(grounds.map(([, params]) => params?.[1])).toEqual(Array(7).fill(E2E_WORLD_VIEW_ID));
    // The place's rows are written from there (ADR-0197).
    const placements = calls(client).filter(([sql]) => /refresh_place_regions/.test(sql));
    expect(placements.map(([, params]) => params?.[0])).toEqual([9001, 9002, 9003, 9006, 9004, 9005, SITES]);
  });

  it("seeds the Walls' gates and the Aqueduct's lines as records in their sites, the north arch turned down", async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);

    await seedE2eFixture();

    // A line is a part's record in its site under the line's reference (ADR-0198).
    const lines = calls(client)
      .filter(([sql]) => /INSERT INTO source_records\s*\(experience_id, whole_id/.test(sql))
      .map(([, params]) => [params?.[0], params?.[1], params?.[2], params?.[3], params?.[4], params?.[6]]);
    expect(lines).toEqual([
      [9101, 9003, 10, '9003-001', 'auto', 'admitted'],
      [9102, 9003, 10, '9003-002', 'pending', 'refused'],
      [9103, 9006, 10, '9006-001', 'auto', 'admitted'],
      [9104, 9006, 10, '9006-002', 'auto', 'admitted'],
    ]);
  });

  it('seeds the curator verified, local, and assigned globally by themself', async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);

    await seedE2eFixture();

    const user = calls(client).find(([sql]) => /INSERT INTO users/.test(sql));
    expect(user?.[0]).toMatch(/'local', true, 'curator'/);
    expect(user?.[1]).toEqual([E2E_CURATOR.email, '$2a$10$hash']);
    const assignment = calls(client).find(([sql]) => /INSERT INTO curator_assignments/.test(sql));
    expect(assignment?.[0]).toMatch(/VALUES \(\$1, 'global', \$1, 'smoke fixture'\)/);
    expect(assignment?.[1]).toEqual([5]);
  });

  it('rewinds the three sequences the pinned ids skipped', async () => {
    const client = makeClient([{ id: 1, kind_id: 1 }]);

    await seedE2eFixture();

    const rewound = calls(client)
      .map(([sql]) => /pg_get_serial_sequence\('(\w+)', 'id'\)/.exec(sql)?.[1])
      .filter(Boolean);
    expect(rewound).toEqual(['world_views', 'regions', 'experiences']);
  });

  it('rolls back when a seeded source is missing, and hands the rollback verdict to release', async () => {
    const client = makeClient([]);
    const rollbackFailure = new Error('connection gone');
    mockedRollback.mockResolvedValueOnce(rollbackFailure);

    await expect(seedE2eFixture()).rejects.toThrow(/Source "UNESCO World Heritage Sites" missing/);

    expect(calls(client).map(([sql]) => sql)).not.toContain('COMMIT');
    expect(mockedRollback).toHaveBeenCalledWith(client);
    expect(client.release).toHaveBeenCalledWith(rollbackFailure);
  });
});
