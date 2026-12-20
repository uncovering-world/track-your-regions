import { describe, it, expect } from 'vitest';
import { addableUses, NOT_IN_WORSHIP, TYPE_VOCABULARIES, typeKindOf, typeLabelOf, typeValues } from './placeTypes.js';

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

  it('offer beside a place\'s uses the vocabularies of their kinds, and Not in worship beside a use of worship (#3133)', () => {
    const values = (shown: (string | null)[]) => addableUses(shown).map((entry) => entry.value);
    // Hagia Sophia's mosque and its span not in worship, beside an end of use no source names.
    expect(values(['mosque', NOT_IN_WORSHIP, null])).toEqual([...typeValues('places-of-worship'), NOT_IN_WORSHIP]);
    expect(addableUses([NOT_IN_WORSHIP]).at(-1)).toEqual({ value: NOT_IN_WORSHIP, label: 'Not in worship' });
    // A bridge's uses offer the bridge kind's types, and no span not in worship.
    expect(values(['bridge'])).toEqual(typeValues('bridges-and-engineering'));
    // Nothing named, or a value no kind declares, offers nothing.
    expect(addableUses([null, 'prison'])).toEqual([]);
  });
});
