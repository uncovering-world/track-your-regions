/**
 * A kind's group narrowed to one type (#589), or to people known worldwide (#3361).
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
    const [heritage, other] = narrowGroups([italy, worship], new Map([['World Heritage Sites', { type: 'natural', worldwide: false }]]), null);
    expect(heritage.experiences.map(row => row.name)).toEqual(['The Dolomites']);
    expect(other).toBe(worship);
  });

  it("keeps a famous person's place under each thing that happened there (ADR-0281)", () => {
    const famous = { kindName: "Famous people's places", experiences: [{ id: 1, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived', 'died'] }] }] };
    const kept = (type: string) => narrowGroups([famous], new Map([[famous.kindName, { type, worldwide: false }]]), null)[0].experiences.length;
    expect(['residence', 'place-of-death', 'workplace'].map(kept)).toEqual([1, 1, 0]);
  });

  it('leaves only the places of people known worldwide, of the chosen type where there is one (#3361)', () => {
    // Vienna: a home of Beethoven's, the place Schubert died in, and a home of Elfriede Jelinek's.
    const famous = { kindName: "Famous people's places", experiences: [
      { id: 1, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived'] }], person_known_worldwide: true },
      { id: 2, kind_id: 11, type: 'place-of-death', marked_lives: [{ acts: ['died'] }], person_known_worldwide: true },
      { id: 3, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived'] }] },
    ] };
    const kept = (type: string | null, keepId: number | null = null) =>
      narrowGroups([famous], new Map([[famous.kindName, { type, worldwide: true }]]), keepId)[0].experiences.map(row => row.id);
    expect(kept(null)).toEqual([1, 2]);
    expect(kept('residence')).toEqual([1]);
    expect(kept('residence', 3)).toEqual([1, 3]);
  });

  it('keeps the open card whatever its type', () => {
    const [heritage] = narrowGroups([italy], new Map([['World Heritage Sites', { type: 'natural', worldwide: false }]]), 829);
    expect(heritage.experiences.map(row => row.name)).toEqual(['Pompeii', 'The Dolomites']);
  });

  it('changes nothing where no kind is narrowed', () => {
    const groups = [italy, worship];
    expect(narrowGroups(groups, new Map(), null)).toEqual(groups);
  });
});
