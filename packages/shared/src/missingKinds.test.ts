import { describe, expect, it } from 'vitest';
import { kindMoves, movesInWords, rankedKinds } from './missingKinds.js';

describe('the order read out of the ranking', () => {
  it('takes the ranked kinds in their order, and none of those left off', () => {
    expect(rankedKinds([
      '| Place | Kind | Entries |', '|---:|---|---:|',
      '| 1 | Regional food `regional-food` | 465 |', '| 2 | Parks & gardens `parks-and-gardens` | 283 |',
      '', '## Left off', '', '| Casinos `casinos` | 3 |',
    ].join('\n'))).toEqual(['regional-food', 'parks-and-gardens']);
  });
});

describe('what moved between two rankings', () => {
  const before = ['food', 'parks', 'hotels', 'nature', 'beaches'];

  it('names the one kind that jumped, and not those it passed', () => {
    expect(movesInWords(kindMoves(before, ['beaches', 'food', 'parks', 'hotels', 'nature']))).toEqual(['beaches went from place 5 to 1']);
    expect(movesInWords(kindMoves(before, ['parks', 'hotels', 'nature', 'food', 'beaches']))).toEqual(['food went from place 1 to 4']);
  });

  it('names what entered and what left, and moves nobody for it', () => {
    expect(movesInWords(kindMoves(before, ['food', 'markets', 'hotels', 'nature', 'beaches']))).toEqual(['markets entered the ranking', 'parks left the ranking']);
  });

  it('names a kind whose place kept its number while another left', () => {
    expect(movesInWords(kindMoves(['a', 'b', 'c'], ['c', 'b']))).toEqual(['a left the ranking', 'b changed its order among the others and stays at place 2']);
  });

  it('says nothing of the same order', () => {
    expect(movesInWords(kindMoves(before, before))).toEqual([]);
    expect(movesInWords(kindMoves([], []))).toEqual([]);
  });
});
