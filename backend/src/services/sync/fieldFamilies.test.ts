import { describe, expect, it } from 'vitest';
import { FAMILY_FIELDS, fieldsOfOthers, keptForFamilies } from './fieldFamilies.js';

/**
 * A run writes another family's fields as the place holds them (ADR-0109,
 * #1534): the Acropolis keeps UNESCO's names, text and page under an
 * Archaeology run that reads none of them. Its inscription facts are not the
 * place's at all: they are on its World Heritage membership (#2068).
 */

const STORED = {
  name_local: { en: 'Acropolis, Athens', fr: "Acropole d'Athènes" },
  description: 'The Acropolis of Athens and its monuments are universal symbols of the classical spirit.',
  metadata: { unescoUrl: 'https://whc.unesco.org/en/list/404', wikidataQid: 'Q131013' },
};
const RUN = {
  nameLocal: { en: 'Acropolis of Athens' },
  description: null,
  metadata: { wikidataQid: 'Q131013', website: 'https://odysseus.culture.gr/' },
};

describe('keeping the fields another family of sources brings (#1534)', () => {
  it('puts back UNESCO\'s fields and leaves the run\'s own and the shared ones', () => {
    expect(keptForFamilies(RUN, STORED, FAMILY_FIELDS.unesco)).toEqual({
      nameLocal: STORED.name_local,
      description: STORED.description,
      metadata: {
        wikidataQid: 'Q131013', website: 'https://odysseus.culture.gr/',
        unescoUrl: 'https://whc.unesco.org/en/list/404',
      },
    });
  });

  it('drops a key of the other family the place does not hold, rather than writing the run\'s', () => {
    const kept = keptForFamilies({ ...RUN, metadata: { ...RUN.metadata, unesco: { description: true } } }, STORED, FAMILY_FIELDS.unesco);
    expect(kept.metadata).not.toHaveProperty('unesco');
  });

  it("keeps what the map said of an outline and a marker's own object apart, whichever run writes (ADR-0277)", () => {
    const outline = { object: 'way/152327656', verdict: 'ruin' };
    const marker = { object: 'node/12853567920', tag: 'historic=memorial' };
    const stored = { ...STORED, metadata: { osm: outline, markerObject: marker } };
    const written = (own: object, others: number[], sourceId: number) =>
      keptForFamilies({ ...RUN, metadata: { ...own } }, stored, fieldsOfOthers(sourceId, others)).metadata;
    expect(written({ markerObject: { ...marker, readAt: 'today' } }, [6], 14))
      .toEqual({ osm: outline, markerObject: { ...marker, readAt: 'today' } });
    expect(written({ osm: { ...outline, readAt: 'today' } }, [14], 6)).toMatchObject({ osm: { readAt: 'today' }, markerObject: marker });
  });

  it('changes nothing where no other family holds the place', () => {
    expect(keptForFamilies(RUN, STORED, { columns: [], metadata: [] })).toBe(RUN);
  });
});

describe("UNESCO's page about a site (#1851)", () => {
  it('is kept on a place no UNESCO membership holds, and written by UNESCO\'s own run', () => {
    // Khajuraho's place of worship carries the page migration 107 moved out of its website.
    expect(fieldsOfOthers(2, []).metadata).toContain('unescoUrl');
    expect(fieldsOfOthers(4, [2]).metadata).toContain('unescoUrl');
    expect(fieldsOfOthers(1, []).metadata).not.toContain('unescoUrl');
  });
});

describe('a kind\'s own field, which no family keeps (ADR-0153)', () => {
  it('is never written as the place holds it, since it is not stored on the place', () => {
    // Charminar is held by Places of worship (4) and by Monuments & memorials
    // (6): neither keeps a year or makers in the place's metadata. Its makers
    // are rows of their own (`makerWrites.ts`, #2651), and no year is stored.
    for (const [sourceId, others] of [[4, [6]], [6, [3]], [2, [4, 5]], [7, [6, 8]], [1, [3, 4, 5, 6]]] as const) {
      const kept = fieldsOfOthers(sourceId, others).metadata;
      for (const key of ['year', 'creators']) {
        expect([sourceId, key, kept.includes(key)]).toEqual([sourceId, key, false]);
      }
    }
  });
});
