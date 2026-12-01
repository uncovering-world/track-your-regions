/**
 * Tests for changeset persistence.
 *
 * A run can produce thousands of rows, so a batch of them goes in two
 * statements in one transaction (the change rows, then their fields), each
 * bound as one array per column, rather than one statement per object.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({ query: vi.fn(), inTransaction: vi.fn() }));

vi.mock('../../db/index.js', () => ({
  pool: { query: vi.fn() },
  inTransaction: mocks.inTransaction,
}));

import { recordSyncChanges, CHANGE_INSERT_BATCH_SIZE, type ChangeRecord } from './changeRecorder.js';

const mockedQuery = mocks.query;

/** The statements of one call, by the table each writes (the id draw is neither). */
function writes(table: string): Array<[string, unknown[]]> {
  return mockedQuery.mock.calls
    .filter(call => String(call[0]).includes(`INSERT INTO ${table}`))
    .map(call => [String(call[0]), call[1] as unknown[]]);
}

function record(overrides: Partial<ChangeRecord> = {}): ChangeRecord {
  return {
    syncLogId: 9,
    experienceId: 501,
    externalId: '156',
    nameSnapshot: 'Serengeti National Park',
    changeType: 'updated',
    changedFields: [{
      field: 'description', old: 'a', new: 'b', significance: 'minor',
      curatedConflict: false, held: false,
    }],
    contents: null,
    significance: 'minor',
    error: null,
    ...overrides,
  };
}

describe('recordSyncChanges', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    // The id draw answers one id per row asked for; every write answers nothing.
    mockedQuery.mockImplementation(async (sql: string, params: unknown[]) => (
      String(sql).includes('nextval')
        ? { rows: Array.from({ length: params[0] as number }, (_, k) => ({ id: String(1000 + k) })) }
        : { rows: [] }));
    mocks.inTransaction.mockReset();
    mocks.inTransaction.mockImplementation(async (work: (client: unknown) => unknown) => work({ query: mockedQuery }));
  });

  it('writes nothing when there is nothing to write', async () => {
    await recordSyncChanges([]);

    expect(mockedQuery).not.toHaveBeenCalled();
    expect(mocks.inTransaction).not.toHaveBeenCalled();
  });

  it('inserts a batch as one statement over one array per column, whatever its size', async () => {
    await recordSyncChanges([record(), record({ externalId: '157', experienceId: 502 })]);

    const [[sql, params]] = writes('experience_sync_changes');
    expect(sql).toContain('unnest(');
    // Nine arrays and no per-row placeholder: ids, run, object, reference,
    // name, type, contents, significance and error.
    expect(params).toHaveLength(9);
    expect(params.every(Array.isArray)).toBe(true);
    expect(params[0]).toEqual(['1000', '1001']);
    expect(params[3]).toEqual(['156', '157']);
    expect(params[2]).toEqual([501, 502]);
  });

  it('writes a record\'s fields as rows of their own, hanging on its change row', async () => {
    await recordSyncChanges([
      record(),
      record({ externalId: '157', changedFields: [
        { field: 'name', old: 'a', new: 'b', significance: 'major', curatedConflict: false, held: true },
        { field: 'metadata.website', old: undefined, new: 'https://x.example', significance: 'minor', curatedConflict: true, held: false },
      ] }),
    ]);

    const [[sql, params]] = writes('experience_sync_change_fields');
    expect(sql).toContain('unnest(');
    expect(params).toHaveLength(9);
    // One entry per field, in record order, under the id of the change they belong to.
    expect(params[0]).toEqual(['1000', '1001', '1001']);
    expect(params[1]).toEqual(['description', 'name', 'metadata.website']);
    // A side the record holds no value for is SQL NULL, not a jsonb null.
    expect(params[2]).toEqual([JSON.stringify('a'), JSON.stringify('a'), null]);
    expect(params[3]).toEqual([JSON.stringify('b'), JSON.stringify('b'), JSON.stringify('https://x.example')]);
    expect(params[5]).toEqual([false, false, true]);
    expect(params[6]).toEqual([false, true, false]);
  });

  it('writes no field statement for records with no fields', async () => {
    await recordSyncChanges([record({ changedFields: null }), record({ changedFields: [] })]);

    expect(writes('experience_sync_changes')).toHaveLength(1);
    expect(writes('experience_sync_change_fields')).toHaveLength(0);
  });

  it('splits large runs into batches, one transaction each', async () => {
    const many = Array.from({ length: CHANGE_INSERT_BATCH_SIZE + 3 }, (_, i) =>
      record({ externalId: String(i), experienceId: i }));

    await recordSyncChanges(many);

    expect(mocks.inTransaction).toHaveBeenCalledTimes(2);
    expect(writes('experience_sync_changes')).toHaveLength(2);
    expect((writes('experience_sync_changes')[0][1][0] as unknown[])).toHaveLength(CHANGE_INSERT_BATCH_SIZE);
    expect((writes('experience_sync_changes')[1][1][0] as unknown[])).toHaveLength(3);
  });

  it('accepts a failed record with no experience id', async () => {
    await recordSyncChanges([record({
      changeType: 'failed',
      experienceId: null,
      changedFields: null,
      significance: null,
      error: 'No valid coordinates',
    })]);

    const [[, params]] = writes('experience_sync_changes');
    expect(params[2]).toEqual([null]);
    expect(params[8]).toEqual(['No valid coordinates']);
  });

  it('serialises the contents delta as JSON, keyed by kind', async () => {
    await recordSyncChanges([record({
      contents: { locations: { added: [{ name: 'Zehlendorf', ref: '1239-006' }], withdrawn: [], returned: [], changed: [] } },
    })]);

    const [[, params]] = writes('experience_sync_changes');
    const serialised = (params[6] as unknown[])[0];
    // Keyed by kind at the top level (ADR-0026 decision 1), so a reader asks
    // about points or works without the two ever being confused for each other.
    expect(JSON.parse(String(serialised)).locations.added[0].ref).toBe('1239-006');
  });

  it('writes SQL NULL where the run moved no contents, not a jsonb null', async () => {
    await recordSyncChanges([record({ contents: null })]);

    // `JSON.stringify(null)` is the string `'null'`, which a `::jsonb` cast
    // accepts and stores as a jsonb null — indistinguishable in a query from a
    // recorded delta and not NULL to `IS NULL`. The column comment turns on that
    // distinction, so the serialisation has to keep it.
    const [[, params]] = writes('experience_sync_changes');
    expect(params[6]).toEqual([null]);
  });
});
