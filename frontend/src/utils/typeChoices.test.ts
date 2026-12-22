import { describe, expect, it } from 'vitest';
import { narrowToType, offeredType, typeChoices, typesOf, typeWordsOf } from './typeChoices';
import { typeLabelFor } from './experienceTypes';

describe('typeChoices (#589)', () => {
  it('offers the types a list holds, the most common first', () => {
    // A World Heritage list: two cultural sites, one natural, one with no type.
    expect(typeChoices([{ kind_id: 1, type: 'cultural' }, { kind_id: 1, type: 'natural' }, { kind_id: 1, type: 'cultural' }, { kind_id: 1, type: null }]))
      .toEqual([{ type: 'cultural', count: 2 }, { type: 'natural', count: 1 }]);
  });

  it('offers nothing where one type, or none, is all there is', () => {
    expect(typeChoices([{ kind_id: 4, type: 'cathedral' }, { kind_id: 4, type: 'cathedral' }])).toEqual([]);
    expect(typeChoices([{ kind_id: 4, type: null }, { kind_id: 4 }])).toEqual([]);
  });

  it("names a type as its kind's vocabulary does, and keeps a value it has no word for", () => {
    expect(typeLabelFor(1, 'cultural')).toBe('Cultural');
    expect(typeLabelFor(4, 'gurdwara')).toBe('gurdwara');
  });
});

describe('narrowToType (#589)', () => {
  it('keeps the rows of the chosen type, and every row when none is chosen', () => {
    const rows = [{ id: 1, kind_id: 1, type: 'cultural' }, { id: 2, kind_id: 1, type: 'natural' }, { id: 3, kind_id: 1, type: null }];
    expect(narrowToType(rows, 'natural').map(r => r.id)).toEqual([2]);
    expect(narrowToType(rows, null)).toBe(rows);
  });
});

describe("a famous person's place (ADR-0281)", () => {
  // Elin Pelin's house in Sofia, a birthplace, and one whose acts nobody has read.
  const pelin = { id: 1, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived', 'worked', 'died'] }] };
  const rows = [pelin, { id: 2, kind_id: 11, type: 'birthplace', marked_lives: [{ acts: ['born'] }] }, { id: 3, kind_id: 11, type: null, marked_lives: [{ acts: [] }] }];

  it('is counted and found under each thing that happened there', () => {
    expect(typeChoices(rows).map(({ type, count }) => [type, count]))
      .toEqual([['birthplace', 1], ['place-of-death', 1], ['residence', 1], ['workplace', 1]]);
    for (const type of ['residence', 'workplace', 'place-of-death']) expect(narrowToType(rows, type)).toEqual([pelin]);
    expect(typeWordsOf(pelin)).toEqual(['Residence', 'Workplace', 'Place of death']);
  });

  it('answers to its one type in another kind, and where no life is read', () => {
    expect(typesOf({ ...pelin, kind_id: 5, type: 'museum' })).toEqual(['museum']);
    expect(typesOf({ kind_id: 11, type: 'residence' })).toEqual(['residence']);
  });
});

describe('offeredType (#589)', () => {
  it('drops a chosen type the choices no longer offer', () => {
    // Natural was chosen while the lost places showed; hidden again, one type is left and no chip.
    const choices = [{ type: 'cultural', count: 9 }, { type: 'natural', count: 3 }];
    expect(offeredType(choices, 'natural')).toBe('natural');
    expect(offeredType([], 'natural')).toBeNull();
    expect(offeredType(choices, null)).toBeNull();
  });
});
