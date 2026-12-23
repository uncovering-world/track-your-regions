/**
 * Tests for the clauses two batch notices share: each is a claim about
 * what happened, pinned on its own.
 */

import { describe, it, expect } from 'vitest';
import { namedWithRest, outOfScopeClause, refusalClauses } from './noticeClauses';

describe('namedWithRest', () => {
  it('names the first five and counts the rest', () => {
    expect(namedWithRest(['a', 'b'])).toBe('a, b');
    expect(namedWithRest(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('a, b, c, d, e and 2 more');
  });
});

describe('refusalClauses', () => {
  it('groups by reason, quoting it once for several objects and inline for one', () => {
    expect(refusalClauses([
      { name: 'A', error: 'stale' },
      { name: 'B', error: 'stale' },
      { name: 'C', error: 'deadlock' },
    ])).toEqual([
      '2 objects refused — A, B. Each: “stale”.',
      'C refused — deadlock.',
    ]);
  });
});

describe('outOfScopeClause', () => {
  it('says what was left alone, and nothing when nothing was', () => {
    expect(outOfScopeClause(0)).toEqual([]);
    expect(outOfScopeClause(3)).toEqual(['3 objects outside your scope, left alone.']);
  });
});
