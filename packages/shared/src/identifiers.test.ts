import { describe, expect, it } from 'vitest';
import { IDENTIFIER_SHAPES, isOsmObject, SOURCE_ID_SHAPES } from './identifiers.js';

describe('an OpenStreetMap object (ADR-0232 decision 2)', () => {
  it('is named by its type and id, as a person quotes it', () => {
    // The Pergamon Museum's building, Naqsh-e Jahan Square, the Roland of Bremen.
    expect(isOsmObject('way/313659704')).toBe(true);
    expect(isOsmObject('relation/15540548')).toBe(true);
    expect(isOsmObject('node/240109189')).toBe(true);
  });

  it('is never a bare number, an id of 0, another type or a URL', () => {
    expect(isOsmObject('313659704')).toBe(false);
    expect(isOsmObject('way/0')).toBe(false);
    expect(isOsmObject('changeset/1')).toBe(false);
    expect(isOsmObject('W313659704')).toBe(false);
    expect(isOsmObject('https://www.openstreetmap.org/way/313659704')).toBe(false);
    expect(isOsmObject('way/313659704,way/1')).toBe(false);
  });

  it('has one shape, whether a source names it or a curator does', () => {
    expect(SOURCE_ID_SHAPES['osm-object']).toBe(IDENTIFIER_SHAPES.osm);
  });
});

describe("a World Heritage component's reference", () => {
  it("is the List's, or the site's number with the code or item Wikidata gives a component the List does not list (#3078)", () => {
    const shape = SOURCE_ID_SHAPES['whc-component'];
    for (const ref of ['868-017', '985ter-001', '823-001B', '540-003a 1', '1567-FL08', '868-Q217452']) expect(shape.test(ref)).toBe(true);
    for (const ref of ['1567-FL', '868-fl08', '868-', 'Q217452', 'FL08', '1567-FL 08', '868 017', '868-001-a', '1567-SO09-1', '868-ABCD1']) {
      expect(shape.test(ref)).toBe(false);
    }
  });
});
