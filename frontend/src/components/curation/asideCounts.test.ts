import { describe, it, expect } from 'vitest';
import { countsWithout } from './asideCounts';
import type { QueueRow } from './queueRows';
import type { QueueFacets } from '../../api/reviewQueue';

const FACETS: QueueFacets = {
  kind: [{ kind: 'arrival', count: 12445 }, { kind: 'missing', count: 3 }, { kind: 'held', count: 40 }],
  source: [{ id: 3, name: 'Public art', count: 9000 }, { id: 1, name: 'UNESCO World Heritage Sites', count: 3 }],
  region: [{ id: 5, name: 'North America', worldView: 'GADM', count: 800 }],
  picked: null,
  run: [{ id: 301, sourceId: 3, completedAt: '2026-11-03T10:00:00Z', count: 500, setAside: false }],
  setAside: { batches: 0 },
};

function row(over: Partial<QueueRow>): QueueRow {
  return {
    key: 'waiting:126', kind: 'waiting', id: 126, name: 'Statue of Liberty', placeKind: 'Public art',
    question: 'waiting to be published', askedAt: null, runId: 301, specific: '', subs: ['arrival'], ...over,
  };
}

describe('countsWithout', () => {
  it('takes an arrival let in off the total, its kind, its run and the run’s source', () => {
    const { total, facets } = countsWithout(16791, FACETS, [row({})]);
    expect(total).toBe(16790);
    expect(facets?.kind.find(k => k.kind === 'arrival')?.count).toBe(12444);
    expect(facets?.run[0].count).toBe(499);
    expect(facets?.source.find(s => s.id === 3)?.count).toBe(8999);
    // The row's regions are not on it: the region chip waits for the re-read.
    expect(facets?.region[0].count).toBe(800);
    // Nothing the row is not counted under moves.
    expect(facets?.kind.find(k => k.kind === 'held')?.count).toBe(40);
    expect(facets?.source.find(s => s.id === 1)?.count).toBe(3);
  });

  it('counts a waiting row under each gated kind it groups, and any other row under its own', () => {
    const { facets } = countsWithout(100, FACETS, [
      row({ subs: ['arrival', 'held'] }),
      row({ key: 'missing:77', kind: 'missing', id: 77, subs: [], runId: null }),
    ]);
    expect(facets?.kind.map(k => k.count)).toEqual([12444, 2, 39]);
    expect(facets?.run[0].count).toBe(499);
  });

  it('changes nothing with nothing aside, and never counts below none', () => {
    expect(countsWithout(5, FACETS, [])).toEqual({ total: 5, facets: FACETS });
    expect(countsWithout(0, undefined, [row({})])).toEqual({ total: 0, facets: undefined });
  });
});
