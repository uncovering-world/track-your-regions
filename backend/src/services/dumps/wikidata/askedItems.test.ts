import { beforeEach, describe, expect, it, vi } from 'vitest';
import { IdSet } from './idSets.js';

const query = vi.fn();
vi.mock('../../../db/index.js', () => ({ pool: { query } }));
vi.mock('../../famousPeople/people.js', () => ({ readFamousPeople: () => new Map([['Q7327', {}], ['Q5588', {}]]) }));
const { itemsAsked, keepAsked } = await import('./askedItems.js');

const holding = (...ids: number[]) => {
  const kept = new IdSet();
  for (const id of ids) kept.add(id);
  return kept;
};

beforeEach(() => { query.mockReset(); });

describe('the items the Wikidata copy keeps because a run asks about them (ADR-0300 decision 5)', () => {
  it('are the listed people, what the articles link and the works a curator placed, each once', async () => {
    query.mockResolvedValueOnce({ rows: [{ item: 'Q5588' }, { item: 'Q99' }] }).mockResolvedValueOnce({ rows: [{ item: 'Q99' }, { item: 'Q106' }] });
    const note = vi.fn();
    expect(await itemsAsked(note)).toEqual([7327, 5588, 99, 106]);
    expect(note).not.toHaveBeenCalled();
  });

  it('says so where no articles are kept', async () => {
    query.mockResolvedValue({ rows: [] });
    const note = vi.fn();
    expect(await itemsAsked(note)).toEqual([7327, 5588]);
    expect(note).toHaveBeenCalledWith(expect.stringContaining('build this copy again after theirs'));
  });

  it('counts those no rule had kept, and tells as many others apart', () => {
    const kept = holding(5588);
    const { count, key } = keepAsked(kept, [7327, 5588, 99]);
    expect(count).toBe(2);
    expect([99, 5588, 7327].every(id => kept.has(id))).toBe(true);
    expect(keepAsked(holding(5588), [99, 7327]).key).toBe(key);
    expect(keepAsked(holding(5588), [98, 7327])).toMatchObject({ count: 2, key: expect.not.stringMatching(key) });
  });
});
