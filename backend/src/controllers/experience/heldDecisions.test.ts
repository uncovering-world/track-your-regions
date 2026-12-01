/**
 * An answer is recorded as the catalogue stores it (#835, ADR-0225).
 *
 * A part's answer is keyed by the record or the work its changeset entry
 * resolves to, the entry's name tidied as the catalogue stores a name: a record
 * filed before the writers tidied names its part with the run of spaces the run
 * saw, and a lookup by that would not meet the tidied record the next run
 * files. The value is recorded tidied too, and every answer carries the source
 * of the run that proposed it.
 */

import { describe, it, expect, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { heldPartAnsweredSql, heldPartRefusedSql, recordHeldAnswers } from './heldDecisions.js';
import { tidyLabelSql } from '../../services/sync/labelFold.js';

function fakeClient() {
  // A part's lookup answers with its record or its work (`recordHeldAnswers`);
  // every other statement is the answer's write.
  const query = vi.fn(async (sql: string, params: unknown[]) => (
    sql.includes('AS record,') && sql.includes('AS work')
      ? { rows: [{ record: params[1] === 'locations' ? 901 : null, work: params[1] === 'treasures' ? 902 : null, location: null }], rowCount: 1 }
      : { rows: [], rowCount: 1 }));
  return { client: { query } as unknown as PoolClient, query };
}

/**
 * The parameters of each answer's write, past the lookup of a part's record
 * (ADR-0213 decision 4): experience, record, work, field, answer, value, who
 * answered, the run whose source it is, the point and whether the source is named.
 */
function inserts(query: { mock: { calls: unknown[][] } }): unknown[][] {
  return query.mock.calls
    .filter(call => String(call[0]).includes('INSERT INTO experience_held_decisions'))
    .map(call => call[1] as unknown[]);
}

describe('recordHeldAnswers', () => {
  it('records the part name and a name-carrying value as a person would type them', async () => {
    const { client, query } = fakeClient();

    await recordHeldAnswers(client, 1184, 7, 'refused', [
      { row: { kind: 'locations', ref: '874-752', name: 'marmalo  IV', field: 'name' }, value: ' marmalo  V ' },
      { row: { kind: 'treasures', ref: 'Q1', name: 'W', field: 'artists' }, value: ['Ivan  Shishkin', 7] },
      { row: { kind: null, ref: null, name: null, field: 'nameLocal.ar' }, value: 'a  b' },
    ], 170);

    const bound = inserts(query);
    // The part's name is looked up tidied; the answer is keyed by what it resolves to.
    const lookups = query.mock.calls.filter(call => String(call[0]).includes('AS record,'));
    expect(lookups[0][1]).toEqual([1184, 'locations', '874-752', 'marmalo IV']);
    expect(bound[0].slice(1, 3)).toEqual([901, null]);
    expect(bound[0][5]).toBe(JSON.stringify('marmalo V'));
    expect(bound[1].slice(1, 3)).toEqual([null, 902]);
    expect(bound[1][5]).toBe(JSON.stringify(['Ivan Shishkin', 7]));
    expect(bound[2].slice(1, 3)).toEqual([null, null]);
    expect(bound[2][5]).toBe(JSON.stringify('a b'));
  });

  it('leaves a value that is not a name as it is', async () => {
    const { client, query } = fakeClient();

    await recordHeldAnswers(client, 1184, 7, 'refused', [
      { row: { kind: 'locations', ref: '874-752', name: 'marmalo IV', field: 'location' }, value: { lon: 3, lat: 4 } },
      { row: { kind: null, ref: null, name: null, field: 'subtitle' }, value: 'x  y' },
    ], 170);

    const bound = inserts(query);
    expect(bound[0][5]).toBe(JSON.stringify({ lon: 3, lat: 4 }));
    expect(bound[1][5]).toBe(JSON.stringify('x  y'));
  });

  it('names the run\'s source only on the kind\'s type, which is the source\'s alone (ADR-0125)', async () => {
    const { client, query } = fakeClient();

    await recordHeldAnswers(client, 6192, 7, 'published', [
      { row: { kind: null, ref: null, name: null, field: 'type' }, value: 'museum' },
      { row: { kind: null, ref: null, name: null, field: 'subtitle' }, value: 'x' },
      { row: { kind: null, ref: null, name: null, field: 'name' }, value: 'y' },
      { row: { kind: 'treasures', ref: 'Q1', name: 'W', field: 'type' }, value: 'statue' },
    ], 170);

    // The object's field is inserted directly, with no lookup of a record. The
    // source is read off the run (parameter 8) only where parameter 10 is true:
    // the object's `type`. Every other field, and every part's, is the place's.
    const writes = query.mock.calls.filter(call => String(call[0]).includes('INSERT INTO experience_held_decisions'));
    expect(writes).toHaveLength(4);
    for (const [sql, params] of writes) {
      expect(String(sql)).toContain('CASE WHEN $10::boolean THEN (SELECT source_id FROM experience_sync_logs WHERE id = $8) END');
      expect((params as unknown[])[7]).toBe(170);
    }
    expect(query.mock.calls.filter(call => String(call[0]).includes('AS record,'))).toHaveLength(1);
    expect(inserts(query).map(params => [params[3], params[9]])).toEqual([
      ['type', true], ['subtitle', false], ['name', false], ['type', false],
    ]);
  });

  it('keys a point of a place that is no serial site by its location', async () => {
    const query = vi.fn(async (sql: string) => (
      sql.includes('AS record,') ? { rows: [{ record: null, work: null, location: 55 }], rowCount: 1 } : { rows: [], rowCount: 1 }));

    await recordHeldAnswers({ query } as unknown as PoolClient, 6192, 7, 'refused', [
      { row: { kind: 'locations', ref: 'cast-3', name: 'Cast 3', field: 'name' }, value: 'x' },
    ], 170);

    const [params] = inserts(query);
    expect(params.slice(1, 4)).toEqual([null, null, 'name']);
    expect(params[8]).toBe(55);
  });

  it('skips a part that resolves to none of a record, a work and a location', async () => {
    const query = vi.fn(async (sql: string) => (
      sql.includes('AS record,') ? { rows: [{ record: null, work: null, location: null }], rowCount: 1 } : { rows: [], rowCount: 1 }));

    await recordHeldAnswers({ query } as unknown as PoolClient, 6192, 7, 'refused', [
      { row: { kind: 'locations', ref: 'gone', name: 'Gone', field: 'name' }, value: 'x' },
    ], 170);

    expect(inserts(query)).toEqual([]);
  });
});

describe('an answer to a held part, after the run gave its name a capital (#2137)', () => {
  it('still stands against the record that names the part with the capital', () => {
    // The answer was given to *mas de Torres*; the next record names *Mas de Torres*.
    // The record is found by the tidied name, so a capital or a run of spaces does
    // not lose the answer given to it.
    const term = tidyLabelSql("(c->'item'->>'name')");
    expect(heldPartRefusedSql('$1', '$2', '$3', 'c', 'f')).toContain(term);
    expect(heldPartAnsweredSql('$1', '$2', '$3', 'c', 'f')).toContain(term);
  });
});
