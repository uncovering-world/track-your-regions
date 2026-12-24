import { describe, expect, it } from 'vitest';
import {
  AS_OPENED, narrowed, narrowingOffer, offeredType, typeChoices, typesOf, typeWordsOf, worldwideCount,
} from './typeChoices';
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

const ofType = <T extends Parameters<typeof narrowed>[0][number]>(rows: T[], type: string | null) => narrowed(rows, { type, worldwide: false });

describe('narrowed to a type (#589)', () => {
  it('keeps the rows of the chosen type, and every row when none is chosen', () => {
    const rows = [{ id: 1, kind_id: 1, type: 'cultural' }, { id: 2, kind_id: 1, type: 'natural' }, { id: 3, kind_id: 1, type: null }];
    expect(ofType(rows, 'natural').map(r => r.id)).toEqual([2]);
    expect(ofType(rows, null)).toBe(rows);
  });
});

describe("a famous person's place (ADR-0281)", () => {
  // Elin Pelin's house in Sofia, a birthplace, and one whose acts nobody has read.
  const pelin = { id: 1, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived', 'worked', 'died'] }] };
  const rows = [pelin, { id: 2, kind_id: 11, type: 'birthplace', marked_lives: [{ acts: ['born'] }] }, { id: 3, kind_id: 11, type: null, marked_lives: [{ acts: [] }] }];

  it('is counted and found under each thing that happened there', () => {
    expect(typeChoices(rows).map(({ type, count }) => [type, count]))
      .toEqual([['birthplace', 1], ['place-of-death', 1], ['residence', 1], ['workplace', 1]]);
    for (const type of ['residence', 'workplace', 'place-of-death']) expect(ofType(rows, type)).toEqual([pelin]);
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

describe('the places of people known worldwide (#3361)', () => {
  // Berlin: Einstein's home and the place he worked, and a home of a person known in Germany.
  const home = { id: 1, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived'] }], person_known_worldwide: true };
  const work = { id: 2, kind_id: 11, type: 'workplace', marked_lives: [{ acts: ['worked'] }], person_known_worldwide: true };
  const local = { id: 3, kind_id: 11, type: 'residence', marked_lives: [{ acts: ['lived'] }] };
  const localDeath = { id: 4, kind_id: 11, type: 'place-of-death', marked_lives: [{ acts: ['died'] }] };
  const berlin = [home, work, local, localDeath];

  it('are offered on their own only where that leaves some places out and some in', () => {
    expect(worldwideCount(berlin)).toBe(2);
    expect(worldwideCount([home, work])).toBeNull();
    expect(worldwideCount([local, localDeath])).toBeNull();
  });

  it('are the only ones left when asked for, and the types and their counts follow', () => {
    const everybody = { type: null, worldwide: false };
    const all = narrowingOffer(berlin, everybody);
    expect(all).toMatchObject({ size: 4, worldwide: 2, total: 4, active: everybody });
    expect(narrowed(berlin, all.active)).toBe(berlin);

    const known = narrowingOffer(berlin, { type: null, worldwide: true });
    expect(known).toMatchObject({ size: 2, worldwide: 2, total: 4 });
    expect(known.types).toEqual([{ type: 'residence', count: 1 }, { type: 'workplace', count: 1 }]);
    expect(narrowed(berlin, known.active)).toEqual([home, work]);
  });

  it('are what a list opens with, and a town with nobody known worldwide opens with its own people (#3487)', () => {
    expect(narrowed(berlin, narrowingOffer(berlin, AS_OPENED).active)).toEqual([home, work]);
    const town = [local, localDeath];
    expect(narrowed(town, narrowingOffer(town, AS_OPENED).active)).toBe(town);
    const heritage = [{ kind_id: 1, type: 'cultural' }, { kind_id: 1, type: 'natural' }];
    expect(narrowed(heritage, narrowingOffer(heritage, AS_OPENED).active)).toBe(heritage);
  });

  it('take back a type none of them is of, so the list is not left empty with no chip to press', () => {
    const { active } = narrowingOffer(berlin, { type: 'place-of-death', worldwide: true });
    expect(active).toEqual({ type: null, worldwide: true });
    // The next choice is made from what is on screen, so taking the tick back brings everybody back.
    expect(narrowed(berlin, { ...active, worldwide: false })).toBe(berlin);
  });

  it('say nothing of a museum listed for its art, though it was the home of one', () => {
    // Casa Azul among art museums.
    expect(worldwideCount([{ kind_id: 2, type: null, person_known_worldwide: true }, { kind_id: 2, type: null }])).toBeNull();
  });
});
