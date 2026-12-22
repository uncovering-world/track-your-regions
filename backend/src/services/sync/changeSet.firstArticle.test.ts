import { describe, expect, it } from 'vitest';
import { computeChangeSet, type ExperienceSnapshot } from './changeSet.js';

/**
 * A Wikipedia article arriving where the place shows none passes the gate
 * (#1964): Waltherplatz in Bolzano, whose item links no English article and a
 * German one. A curator is not asked which language, so there is no question.
 */

const HELD = true;
const FIELD = 'metadata.wikipediaUrl';
const GERMAN = 'https://de.wikipedia.org/wiki/Waltherplatz';
const ITALIAN = 'https://it.wikipedia.org/wiki/Piazza_Walther';

const square = (metadata: Record<string, unknown>): ExperienceSnapshot => ({
  name: 'Waltherplatz',
  nameLocal: {},
  subtitle: 'square in Bolzano, Italy',
  description: null,
  type: 'square',
  tags: [],
  lon: 11.3547,
  lat: 46.4983,
  imageUrl: null,
  metadata: { wikidataQid: 'Q17505282', ...metadata },
});

describe('an article where the place shows none (#1964)', () => {
  it('is written past the gate on a held row, and says why', () => {
    for (const empty of [{ wikipediaUrl: null }, { wikipediaUrl: '' }, {}]) {
      const result = computeChangeSet(square(empty), square({ wikipediaUrl: GERMAN }), [], HELD);
      expect(result.heldFields).toEqual([]);
      expect(result.changedFields.map(f => [f.field, f.held, f.passedTheGate])).toEqual([[FIELD, false, 'first-article']]);
    }
  });

  it('is written as any change on a row the gate does not hold', () => {
    const result = computeChangeSet(square({ wikipediaUrl: null }), square({ wikipediaUrl: GERMAN }), [], false);
    expect(result.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([[FIELD, undefined]]);
  });

  it('holds an article replaced or removed', () => {
    for (const next of [ITALIAN, null]) {
      const result = computeChangeSet(square({ wikipediaUrl: GERMAN }), square({ wikipediaUrl: next }), [], HELD);
      expect(result.heldFields.map(f => [f.field, f.passedTheGate])).toEqual([[FIELD, undefined]]);
      expect(result.changedFields).toEqual([]);
    }
  });

  it("keeps a curator's claim that the place has none", () => {
    const result = computeChangeSet(square({ wikipediaUrl: null }), square({ wikipediaUrl: GERMAN }), [FIELD], HELD);
    expect(result.curatedConflicts.map(f => [f.field, f.passedTheGate])).toEqual([[FIELD, undefined]]);
    expect(result.changedFields).toEqual([]);
  });
});
