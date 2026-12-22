/**
 * A kind's group narrowed to one type (#589).
 */

import { describe, expect, it } from 'vitest';
import { narrowGroups } from './kindTypes';

/** Italy's World Heritage group, three of its sites. */
const italy = {
  kindName: 'World Heritage Sites',
  experiences: [
    { id: 829, kind_id: 1, name: 'Pompeii', type: 'cultural' },
    { id: 1237, kind_id: 1, name: 'The Dolomites', type: 'natural' },
    { id: 174, kind_id: 1, name: 'Historic Centre of Florence', type: 'cultural' },
  ],
};
const worship = { kindName: 'Places of worship', experiences: [{ id: 12, kind_id: 4, name: 'St Peter', type: 'basilica' }] };

describe('narrowGroups', () => {
  it("keeps only the chosen type's rows in that kind's group, and leaves the others", () => {
    const [heritage, other] = narrowGroups([italy, worship], new Map([['World Heritage Sites', 'natural']]), null);
    expect(heritage.experiences.map(row => row.name)).toEqual(['The Dolomites']);
    expect(other).toBe(worship);
  });

  it("keeps a famous person's place under each thing that happened there (ADR-0281)", () => {
    const famous = { kindName: "Famous people's places", experiences: [{ id: 1, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived', 'died'] }] }] };
    const kept = (type: string) => narrowGroups([famous], new Map([[famous.kindName, type]]), null)[0].experiences.length;
    expect(['residence', 'place-of-death', 'workplace'].map(kept)).toEqual([1, 1, 0]);
  });

  it('keeps the open card whatever its type', () => {
    const [heritage] = narrowGroups([italy], new Map([['World Heritage Sites', 'natural']]), 829);
    expect(heritage.experiences.map(row => row.name)).toEqual(['Pompeii', 'The Dolomites']);
  });

  it('changes nothing where no kind is narrowed', () => {
    const groups = [italy, worship];
    expect(narrowGroups(groups, new Map(), null)).toEqual(groups);
  });
});
