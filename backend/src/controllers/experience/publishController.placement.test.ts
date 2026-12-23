/**
 * Tests for what publishing does about where the object stands: its commit places it
 * (`placeAtCommit.db.test.ts`), and the outline at a new ground is asked for after it.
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

// Mocked as a module: the pairing a published arrival asks
// for (#1800) opens its own transaction once the publish has committed.
vi.mock('../../services/sync/mergeProposalFinder.js', () => ({
  drainPairing: vi.fn(async () => ({ places: 1, wholeCatalogue: false, open: 0, fromWikidata: 0, fromList: 0 })),
}));

// Mocked as a module too: the outline read a moved ground asks for (#3293)
// runs after the response, on a connection of its own.
vi.mock('../../services/sync/osm/outlinesAfterCommit.js', () => ({ readOutlinesAfterCommit: vi.fn() }));

import { readOutlinesAfterCommit } from '../../services/sync/osm/outlinesAfterCommit.js';
import {
  grantScope, makeClient, mockedQuery, none, only, publish,
  resetPublishMocks,
} from './publishController.fixtures.js';
import { partRecordsReachedSql } from './waitingCounts.js';

const outlinesRead = vi.mocked(readOutlinesAfterCommit);

beforeEach(() => {
  resetPublishMocks();
  outlinesRead.mockClear();
});

describe('a publish leaves the regions to its commit', () => {
  /** A publish of the coordinate a run held for a curator (ADR-0232 decision 5). */
  const releasing = () => makeClient({
    row: { curation_state: 'auto', pending_change_sync_log_id: 53 },
    proposal: [{ field: 'location', old: { lon: 27.34, lat: 37.94 }, new: { lon: 27.341, lat: 37.939 }, held: true }],
  });
  const publishIt = (client: Parameters<typeof publish>[1]) => publish({ expectedSyncLogId: 53 }, client);

  it.each([
    ['an arrival', 'pending', {}], ['one work', 'auto', { treasureIds: [900] }],
  ])('writes no region row itself, and asks for no outline where nothing moved: %s', async (_what, state, body) => {
    grantScope();
    const { client, queries } = makeClient({ row: { curation_state: state } });

    await publish(body, client);

    expect(none(queries, 'experience_shape_regions')).toBe(true);
    expect(none(queries, 'experience_regions')).toBe(true);
    expect(mockedQuery).toHaveBeenCalledTimes(1);   // the existence check, nothing after
    expect(outlinesRead).not.toHaveBeenCalled();
  });

  it('asks for the outline at the ground a held coordinate moved the place to, after the commit (#3293)', async () => {
    grantScope();
    const { client, queries } = releasing();

    const res = await publishIt(client);

    expect(queries.at(-1)?.sql).toBe('COMMIT');
    expect(outlinesRead).toHaveBeenCalledWith([5]);
    expect(outlinesRead.mock.invocationCallOrder[0]).toBeGreaterThan(client.query.mock.invocationCallOrder.at(-1)!);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ appliedFields: ['location'] }));
  });

  it('answers as a publish that was not saved where the commit fails, as it does when the place cannot be placed', async () => {
    grantScope();
    const { client, queries } = releasing();
    const inner = client.query.getMockImplementation()!;
    client.query.mockImplementation(async (sql: string, params?: unknown[]) => {
      if (sql === 'COMMIT') throw new Error('the place could not be placed');
      return inner(sql, params);
    });

    await expect(publishIt(client)).rejects.toThrow('the place could not be placed');

    expect(queries.at(-1)?.sql).toBe('ROLLBACK');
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
