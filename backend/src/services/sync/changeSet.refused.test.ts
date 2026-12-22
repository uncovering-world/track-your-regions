import { describe, expect, it } from 'vitest';
import { computeChangeSet, passingColumns, passingMetadataKeys, type ExperienceSnapshot } from './changeSet.js';

/**
 * A pass writes what nobody has to be asked. A curator who was asked and said
 * no is not overruled by it (#1964): Waltherplatz in Bolzano, whose German
 * article, line and name were each refused, by value.
 */

const GERMAN = 'https://de.wikipedia.org/wiki/Waltherplatz';
const ITALIAN = 'https://it.wikipedia.org/wiki/Piazza_Walther';
const LINE = 'square in Bolzano, Italy';

const square = (overrides: Partial<ExperienceSnapshot> = {}): ExperienceSnapshot => ({
  name: 'Q17505282', nameLocal: {}, subtitle: null, description: null, type: 'square', tags: [], lon: 11.3547, lat: 46.4983, imageUrl: null,
  ...overrides,
  metadata: { wikidataQid: 'Q17505282', wikipediaUrl: null, ...overrides.metadata },
});
const incoming = (overrides: Partial<ExperienceSnapshot> = {}) => square({
  name: 'Waltherplatz', subtitle: LINE, metadata: { wikipediaUrl: GERMAN }, ...overrides,
});
const REFUSED = { name: 'Waltherplatz', subtitle: LINE, 'metadata.wikipediaUrl': GERMAN };

const held = (refused: Record<string, unknown>, proposed = incoming()) =>
  computeChangeSet(square({ refused }), proposed, [], true).heldFields.map(f => [f.field, f.passedTheGate]);

describe('a value a curator refused', () => {
  it('passes the gate as nothing, each field by its own answer', () => {
    expect(held({})).toEqual([]);
    for (const [field, value] of Object.entries(REFUSED)) expect(held({ [field]: value })).toEqual([[field, undefined]]);
  });

  it('is kept out of what the statement writes, by the same rule', () => {
    const before = square({ refused: REFUSED });
    expect(passingColumns(square(), incoming(), [])).toEqual(['name', 'subtitle']);
    expect(passingColumns(before, incoming(), [])).toEqual([]);
    const keys = (refused?: Record<string, unknown>) => passingMetadataKeys(before.metadata, incoming().metadata, [], true, refused);
    expect(keys()).toEqual(['wikipediaUrl']);
    expect(keys(REFUSED)).toEqual([]);
  });

  it('says nothing of another value: that is a new question, and passes', () => {
    expect(held(REFUSED, incoming({ name: 'Piazza Walther', subtitle: 'main square of Bolzano', metadata: { wikipediaUrl: ITALIAN } }))).toEqual([]);
  });
});
