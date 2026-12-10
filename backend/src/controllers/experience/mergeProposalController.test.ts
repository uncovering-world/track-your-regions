/**
 * The statements the merge-proposal answers rest on (#1249), pinned against
 * the fragments they compose: the pool is a mock, so these read the SQL and
 * not its answer, which `mergeProposalAnswers.db.test.ts` reads on a real
 * database.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() }, rollbackQuietly: vi.fn() }));
vi.mock('./placeMerge.js', () => ({ mergePlaces: vi.fn() }));
vi.mock('./experienceScope.js', () => ({ resolveExperienceScope: vi.fn() }));

import { pool } from '../../db/index.js';
import { resolveExperienceScope } from './experienceScope.js';
import { mergeProposalsScope, openPairs } from './mergeProposalController.js';
import { mergeProposalOpenSql, pairAnchorSql, pairMembershipSql, pairOnCardSql } from './reviewQueuePredicates.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedScope = resolveExperienceScope as unknown as ReturnType<typeof vi.fn>;
const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('the open pairs of a place', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedQuery.mockResolvedValue({ rows: [{ id: 41 }, { id: 42 }] });
  });

  it('asks the one open predicate the queue asks, anchored as the card is', async () => {
    await openPairs(1225, 'all');
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(collapse(sql)).toContain(collapse(mergeProposalOpenSql('p', 'a', 'b')));
    // The lower id, or the kind's place of a pair one item proposed (#2126).
    expect(collapse(sql)).toContain(collapse(`JOIN experiences a ON a.id = ${pairAnchorSql('p')}`));
    expect(collapse(sql)).toContain(collapse(pairOnCardSql('p', '$1')));
    expect(params).toEqual([1225, true]);
  });

  it('narrows a batch accept to the exact pairs, which the parameter decides', async () => {
    await openPairs(1225, 'exact');
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('($2::boolean OR p.exact)');
    expect(params).toEqual([1225, false]);
  });
});

describe("the scope of a place's pairs", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedScope.mockReset();
  });

  it('reads each open pair of the card with its own place and the sources of either place', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ found: true, id: null, place_id: null, source_ids: null }] });
    mockedScope.mockResolvedValue({ permitted: true, logRegionId: null });
    await mergeProposalsScope(7, 'curator', 1225);
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    // Either place's sources, a part's through its site (#1250), and the pair's own place (#2829).
    expect(sql).toContain(pairMembershipSql('p', 'm'));
    expect(collapse(sql)).toContain(collapse(`${pairAnchorSql('p')} AS place_id`));
    expect(collapse(sql)).toContain(collapse(pairOnCardSql('p', 'e.id')));
    expect(collapse(sql)).toContain(collapse(mergeProposalOpenSql('p', 'a', 'b')));
    expect(params).toEqual([1225]);
  });

  it('falls back to the place as a whole once no pair is open', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ found: true, id: null, place_id: null, source_ids: null }] });
    mockedScope.mockResolvedValue({ permitted: true, logRegionId: 6737 });
    expect(await mergeProposalsScope(7, 'curator', 13341)).toEqual({ permitted: true, logRegionId: 6737, found: true, pairs: new Map() });
    expect(mockedScope).toHaveBeenCalledWith(7, 'curator', 13341, 'place');
  });

  it("admits each pair by its own place, in scope for any of its sources, naming that scope's region", async () => {
    // The Old Town's group: the church's pair is asked at the church, the square's at the square.
    mockedQuery.mockResolvedValue({ rows: [
      { found: true, id: 41, place_id: 1225, source_ids: [1, 4] },
      { found: true, id: 42, place_id: 1230, source_ids: [1, 6] },
      { found: true, id: 43, place_id: 1231, source_ids: [1, 7] },
    ] });
    mockedScope.mockImplementation(async (_user: number, _role: string, placeId: number, sourceId: number) => (
      placeId === 1230 && sourceId === 6 ? { permitted: true, logRegionId: 7100 } : { permitted: false, logRegionId: null }
    ));
    expect(await mergeProposalsScope(7, 'curator', 1225)).toEqual({
      permitted: true, logRegionId: 7100, found: true, pairs: new Map([[42, 7100]]),
    });
    // Every source of every pair is asked at that pair's own place, never at the card's.
    expect(mockedScope.mock.calls.map(call => [call[2], call[3]])).toEqual([[1225, 1], [1225, 4], [1230, 1], [1230, 6], [1231, 1], [1231, 7]]);
  });

  it('is not permitted where no pair is in scope, though the card is a place the curator may curate', async () => {
    mockedQuery.mockResolvedValue({ rows: [{ found: true, id: 42, place_id: 1230, source_ids: [6] }] });
    mockedScope.mockImplementation(async (_user: number, _role: string, placeId: number) => (
      { permitted: placeId === 1225, logRegionId: placeId === 1225 ? 6737 : null }
    ));
    expect(await mergeProposalsScope(7, 'curator', 1225)).toEqual({ permitted: false, logRegionId: null, found: true, pairs: new Map() });
  });

  it('says a place that is gone is not found, with no source admitting', async () => {
    mockedQuery.mockResolvedValue({ rows: [] });
    expect(await mergeProposalsScope(7, 'curator', 1)).toEqual({ permitted: false, logRegionId: null, found: false, pairs: new Map() });
    expect(mockedScope).not.toHaveBeenCalled();
  });
});
