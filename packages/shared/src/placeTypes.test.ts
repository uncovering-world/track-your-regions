import { describe, it, expect } from 'vitest';
import { LIFE_ACTS } from './commemorates.js';
import {
  addableUses, FAMOUS_PEOPLES_PLACES_TYPES, TYPE_VOCABULARIES, typeKindOf, typeLabelOf, typesOfActs, typeValues, usesOfKinds,
} from './placeTypes.js';

describe("the kinds' type vocabularies", () => {
  it('give no two kinds the same value, so a value names its kind', () => {
    const owners = new Map<string, string>();
    for (const [kind, entries] of Object.entries(TYPE_VOCABULARIES)) {
      for (const { value } of entries) {
        expect(owners.get(value), `${value} is both ${owners.get(value)}'s and ${kind}'s`).toBeUndefined();
        owners.set(value, kind);
      }
    }
  });

  it('give every type a word of its own within its kind, never its raw value', () => {
    for (const entries of Object.values(TYPE_VOCABULARIES)) {
      const labels = entries.map((entry) => entry.label);
      expect(new Set(labels).size).toBe(labels.length);
      for (const { value, label } of entries) {
        expect(label.trim()).not.toBe('');
        expect(label).not.toBe(value);
      }
    }
  });

  it('name a skyscraper with a deck as the building, never as the deck alone', () => {
    expect(TYPE_VOCABULARIES.skyscrapers).toEqual([
      { value: 'skyscraper', label: 'Skyscraper' },
      { value: 'observation-deck', label: 'Skyscraper with an observation deck' },
    ]);
  });

  it("list a kind's values in its order", () => {
    expect(typeValues('bridges-and-engineering')).toEqual([
      'aqueduct', 'bridge', 'inclined-plane', 'boat-lift', 'lock-flight', 'lock', 'dam', 'tunnel',
    ]);
  });

  it("name a value's kind and its word, and nothing for a value no kind declares", () => {
    expect([typeKindOf('mosque'), typeLabelOf('mosque')]).toEqual(['places-of-worship', 'Mosque']);
    expect([typeKindOf('aqueduct'), typeLabelOf('aqueduct')]).toEqual(['bridges-and-engineering', 'Aqueduct']);
    expect([typeKindOf('prison'), typeLabelOf('prison')]).toEqual([null, null]);
  });

  it('offer beside a place\'s uses the vocabularies of their kinds, and no span not in worship, a condition (#3133, #3254)', () => {
    const values = (shown: (string | null)[]) => addableUses(shown).map((entry) => entry.value);
    // Hagia Sophia's mosque, beside an end of use no source names.
    expect(values(['mosque', null])).toEqual(typeValues('places-of-worship'));
    expect(values(['mosque'])).not.toContain('not-in-worship');
    // A bridge's uses offer the bridge kind's types.
    expect(values(['bridge'])).toEqual(typeValues('bridges-and-engineering'));
    // Nothing named, or a value no kind declares, offers nothing.
    expect(addableUses([null, 'prison'])).toEqual([]);
  });

  it("offer a curator's hand edit the types of the place's kinds, and never World Heritage's criteria (#3133)", () => {
    const values = (kindIds: number[]) => usesOfKinds(kindIds).map((entry) => entry.value);
    // The Mosque-Cathedral of Córdoba: Places of worship (4) and World Heritage (1).
    expect(values([4, 1])).toEqual(typeValues('places-of-worship'));
    expect(values([1])).toEqual([]);
    // The Genbaku Dome: Archaeology (5) and Monuments & memorials (6), each kind's types in turn.
    expect(values([6, 5])).toEqual([...typeValues('monuments-and-memorials'), ...typeValues('archaeology')]);
    // Art Museums (2) files no types, and an id no kind holds names none.
    expect(values([2, 999])).toEqual([]);
  });
});

describe("the types of a famous person's place (ADR-0281)", () => {
  it('have one for each act of a life, in its order', () => {
    expect(FAMOUS_PEOPLES_PLACES_TYPES.map(({ act }) => act)).toEqual([...LIFE_ACTS]);
  });

  it('are what anyone did there, each once, and none where no act is known', () => {
    expect(typesOfActs([{ acts: ['died', 'lived'] }])).toEqual(['residence', 'place-of-death']);
    expect(typesOfActs([{ acts: ['worked'] }, { acts: ['born', 'worked'] }])).toEqual(['birthplace', 'workplace']);
    expect([typesOfActs([]), typesOfActs([{ acts: [] }, { acts: null }, {}])]).toEqual([[], []]);
  });

  it('are no use of a place', () => {
    expect(usesOfKinds([11])).toEqual([]);
  });
});
