/**
 * Which of the rule's refusals a world tier names (#2650): the news a curator
 * reads, and the refusals the source already holds, named so their rows carry
 * this run's reason without a change in the changeset.
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('../publicArt/streetArtQueries.js', () => ({ fetchStreetArtMarks: vi.fn(async () => new Map()) }));

import { namesRefusal, type WorldTier } from './worldTier.js';
import type { WorldBars, WorldRead } from './worldBars.js';

const BARS: WorldBars = { editions: 16, readers: 49_634, guidedReaders: 10_577, pool: 56_962 };

/** A tier over `refused`, the places the source holds refused in the world tier, where nothing reaches a bar but by editions. */
const tierOf = (refused: string[]): WorldTier => {
  const read: WorldRead = {
    readers: new Map(), guided: new Set(), atlas: new Set(),
    memory: { bars: null, readers: new Map(), guided: new Map(), refused: { world: new Set(refused), surroundings: new Set() } },
  };
  return {
    bars: BARS,
    read,
    standing: () => 'out',
    reaches: (c) => c.editions >= BARS.editions,
    noteOf: () => undefined,
  };
};

// A wayside shrine in 3 editions: the long tail of the pool.
const SHRINE = { qid: 'Q9870102', editions: 3 };

describe('namesRefusal', () => {
  it('names as news a refusal of a row the kind admits, of one at the pool\'s floor, or of one a bar would admit', () => {
    const tier = tierOf([]);
    expect(namesRefusal(SHRINE, true, tier)).toEqual({});
    expect(namesRefusal({ qid: 'Q9870103', editions: 15 }, false, tier)).toEqual({});
    expect(namesRefusal({ qid: 'Q9870104', editions: 20 }, false, tier)).toEqual({});
  });

  it('names a refusal of a row the source holds refused as one that stands, and leaves the rest of the long tail unnamed', () => {
    expect(namesRefusal(SHRINE, false, tierOf([SHRINE.qid]))).toEqual({ standing: true });
    expect(namesRefusal(SHRINE, false, tierOf([]))).toBeNull();
    // One the pool's floor names anyway stays news, as before.
    expect(namesRefusal({ qid: 'Q9870103', editions: 15 }, false, tierOf(['Q9870103']))).toEqual({});
  });
});
