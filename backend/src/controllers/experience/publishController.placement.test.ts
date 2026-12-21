/**
 * Tests for where publishing leaves the object: nowhere new, except in the one publish that
 * changes where it is — a held coordinate, the place's or a part's line's.
 *
 * Every assertion is anchored to the one statement it is about, as
 * `publishController.test.ts` explains: `only()` fails when a fragment matches more than one.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn(), connect: vi.fn() },
  // Mirrors the real one, returning the rollback's own failure — which is what
  // `client.release()` needs to destroy a client carrying an open transaction.
  rollbackQuietly: async (c: { query: (s: string) => unknown }) => {
    try { await c.query('ROLLBACK'); return undefined; } catch (e) { return e as Error; }
  },
}));

// Mocked as a module rather than through the pool: placement opens its own
// transaction on its own connection, so driving it through the fake client would
// prove nothing about whether it ran off this one.
vi.mock('../../services/sync/regionAssignmentService.js', () => ({
  worldViewsWithGeometry: vi.fn(async () => [1, 4]),
  assignRegionsForExperiences: vi.fn(async () => 3),
}));

// Mocked as a module for the same reason: the pairing a published arrival asks
// for (#1800) opens its own transaction once the publish has committed.
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 1, wholeCatalogue: false, open: 0, fromWikidata: 0, fromList: 0 })),
}));

// Mocked for the same reason: the outline read a moved ground asks for (#3293)
// runs after the response, on a connection of its own.
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));

import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import {
  grantScope, makeClient, mockedPlace, mockedQuery, mockedWorldViews, none, only, publish,
  resetPublishMocks,
} from './publishController.fixtures.js';
import { partRecordsReachedSql } from './waitingCounts.js';

const outlinesRead = vi.mocked(readOutlinesAfterCommit);

beforeEach(() => {
  resetPublishMocks();
  outlinesRead.mockClear();
});

describe('publishing does not re-place the object', () => {
  it('touches no region assignment', async () => {
    grantScope();
    const { client, queries } = makeClient({ row: { curation_state: 'pending' } });

    await publish({}, client);

    // Placement reads the place's ground (ADR-0232 decision 5), which the run
    // that wrote a `pending` location already placed, and flipping it to
    // `verified` moves nothing. This guards an addition
    // rather than a deletion: "publish places" reads as the obvious symmetry,
    // and doing it would delete and reinsert region rows across every world view
    // with geometry for no change at all.
    expect(none(queries, 'experience_shape_regions')).toBe(true);
    expect(none(queries, 'experience_regions')).toBe(true);
    expect(mockedQuery).toHaveBeenCalledTimes(1);   // the existence check, nothing after
    // The one exception is a held coordinate, and this publish wrote none. Asserted on the service rather than on the SQL, because placement
    // runs off its own connection and issues no statement on this client.
    expect(mockedPlace).not.toHaveBeenCalled();
  });
});

/**
 * The one publish that changes where an object is: a coordinate the gate held,
 * published (ADR-0232 decision 5). Placement reads the place's ground, so the
 * object is placed again once the publication has committed.
 */
describe('publishing a held coordinate places the object again', () => {
  /** A publish of the coordinate a run held for a curator. */
  const releasing = () => makeClient({
    row: { curation_state: 'auto', pending_change_sync_log_id: 53 },
    proposal: [{ field: 'location', old: { lon: 27.34, lat: 37.94 }, new: { lon: 27.341, lat: 37.939 }, held: true }],
  });
  const publishIt = (client: Parameters<typeof publish>[1]) => publish({ expectedSyncLogId: 53 }, client);

  it('places the object again, because its ground moved', async () => {
    grantScope();
    const { client } = releasing();

    await publishIt(client);

    expect(mockedPlace).toHaveBeenCalledWith([5], 1);
    expect(mockedPlace).toHaveBeenCalledWith([5], 4);
    // And asks for its outline at the ground it moved to, once placed (#3293).
    expect(outlinesRead).toHaveBeenCalledWith([5]);
    expect(outlinesRead.mock.invocationCallOrder[0]).toBeGreaterThan(Math.max(...mockedPlace.mock.invocationCallOrder));
  });

  it('places after the commit, on a connection of its own', async () => {
    grantScope();
    const { client, queries } = releasing();
    let committed = false;
    const inner = client.query.getMockImplementation()!;
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql === 'COMMIT') committed = true;
      return inner(sql, params);
    });
    // Recorded and asserted afterwards, never `expect`ed inside the mock: this
    // call is wrapped in the try/catch that turns a placement failure into a
    // reported one, so a failed assertion in here is swallowed and the test
    // passes. Proved by mutation — moving the COMMIT after the placement killed
    // no test until this was recorded instead of asserted.
    let placedBeforeCommit = false;
    mockedPlace.mockImplementation(async () => {
      if (!committed) placedBeforeCommit = true;
      return 3;
    });

    await publishIt(client);

    // `assignRegionsForExperiences` opens a transaction of its own, so calling it
    // from inside this one would have it wait on rows this transaction holds.
    expect(mockedPlace).toHaveBeenCalled();
    expect(placedBeforeCommit).toBe(false);
    expect(queries.some(q => q.sql.includes('experience_shape_regions'))).toBe(false);
  });

  it('tries every world view, even after one of them fails', async () => {
    grantScope();
    const { client } = releasing();
    mockedPlace.mockImplementation(async (_ids: number[], worldViewId: number) => {
      if (worldViewId === 1) throw new Error('world view 1 is busy');
      return 3;
    });

    const res = await publishIt(client);

    // Each world view is its own transaction over its own regions, so one failing
    // says nothing about the next. Stopping at the first would leave the rest
    // stale with nothing naming them.
    expect(mockedPlace).toHaveBeenCalledWith([5], 1);
    expect(mockedPlace).toHaveBeenCalledWith([5], 4);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ placementFailed: true }));
  });

  it('names the world views left stale, because the curator cannot re-place them', async () => {
    grantScope();
    const { client } = releasing();
    mockedQuery.mockResolvedValueOnce({ rows: [{ id: 1, name: 'GADM' }] });
    mockedPlace.mockImplementation(async (_ids: number[], worldViewId: number) => {
      if (worldViewId === 1) throw new Error('world view 1 is busy');
      return 3;
    });

    const res = await publishIt(client);

    // Re-assignment is admin-only, and this endpoint's caller is usually a scoped
    // curator. A boolean plus a line in this process's log leaves them telling an
    // admin "something about regions failed on the Prado", so the answer names
    // each one: the name for the person reading it, the id for the admin they
    // take it to. Only the failures — world view 4 placed and is not in here.
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      placementFailed: true,
      placementFailedWorldViews: [{ id: 1, name: 'GADM' }],
    }));
  });

  it('answers with the ids when the world views cannot be named', async () => {
    grantScope();
    const { client } = releasing();
    mockedQuery.mockRejectedValueOnce(new Error('name lookup failed'));
    mockedPlace.mockRejectedValue(new Error('regions are busy'));

    const res = await publishIt(client);

    // The name is cosmetic and the id is the answer. Failing the whole call over
    // the lookup would report a publication that landed as an error.
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      placementFailedWorldViews: [{ id: 1, name: null }, { id: 4, name: null }],
    }));
  });

  it('says nothing failed when the world views cannot even be listed', async () => {
    grantScope();
    const { client } = releasing();
    mockedWorldViews.mockRejectedValue(new Error('no connection'));

    const res = await publishIt(client);

    // A different sentence from a named world view refusing: nothing was placed at
    // all. It must still not throw, and must still not claim success — and it is
    // the one failure with no world view to name, which the page says in those
    // words rather than printing "world view null".
    expect(mockedPlace).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      placementFailed: true,
      placementFailedWorldViews: [{ id: null, name: null }],
    }));
  });

  it('does not undo the publication when placing afterwards fails', async () => {
    grantScope();
    const { client, queries } = releasing();
    mockedPlace.mockRejectedValue(new Error('regions are busy'));

    const res = await publishIt(client);

    // The publication is committed by then. Throwing here would answer 500 to a
    // curator whose click did land, and the catch above would run ROLLBACK on a
    // transaction that no longer exists.
    expect(queries.at(-1)?.sql).toBe('COMMIT');
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ placementFailed: true }));
  });

  it('places nothing when it moved no coordinate', async () => {
    grantScope();
    const { client } = makeClient({ row: { curation_state: 'auto' } });

    await publish({ treasureIds: [900] }, client);

    // Two placement transactions per world view per works publish, for nothing.
    expect(mockedPlace).not.toHaveBeenCalled();
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  it('leaves a withdrawn part unread even when the caller names it', async () => {
    grantScope();
    const { client, queries } = makeClient({
      row: { curation_state: 'auto' },
      rowCounts: { 'UPDATE source_records rec SET curation_state': 1 },
    });

    await publish({ recordIds: [11] }, client);

    // The named path needs the guard as much as the "all" path does, and it is
    // the same statement — asserted separately because a `($2 IS NULL OR …)`
    // rewrite, or a named-only branch, is exactly how the two would come apart.
    // A part published while its line is withdrawn reappears already `verified`
    // the next time the list gives it, having been on no card at any point.
    const parts = only(queries, 'UPDATE source_records rec SET curation_state');
    expect(parts.sql).toContain(partRecordsReachedSql('$1::int', '$2::int', 'unread'));
    expect(parts.sql).toContain('id = ANY($3::int[])');
    expect(parts.params[2]).toEqual([11]);
  });
});
