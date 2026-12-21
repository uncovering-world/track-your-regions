import { describe, expect, it } from 'vitest';
import { placeAfterJoins } from './equalItemMerges.js';

describe('the place an id stands for after a join (#3293)', () => {
  it('follows a place folded into one that a later item folded too, and leaves the rest as they are', () => {
    const [PART, MIDDLE, KEPT, APART] = [30, 20, 10, 40];
    const placeOf = placeAfterJoins([
      { foldedId: PART, survivorId: MIDDLE },
      { foldedId: MIDDLE, survivorId: KEPT },
    ]);
    expect([PART, MIDDLE, KEPT, APART].map(placeOf)).toEqual([KEPT, KEPT, KEPT, APART]);
  });

  it('answers every id as itself where nothing joined', () => {
    expect([5, 3].map(placeAfterJoins([]))).toEqual([5, 3]);
  });
});
