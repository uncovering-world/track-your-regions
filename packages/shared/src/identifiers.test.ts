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
