import { describe, expect, it } from 'vitest';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { fieldEvidence, withEvidence } from './fieldEvidence.js';

const READ_AT = '2026-11-30';

describe('fieldEvidence (#2650)', () => {
  it("names a Wikidata run's field by the item and the statement it read", () => {
    // Aqua Virgo's proposed point is Wikidata Q600139's coordinate.
    const aquaVirgo = { sourceId: 8, externalId: 'Q600139', metadata: null };
    expect(fieldEvidence('location', aquaVirgo, READ_AT))
      .toEqual({ door: 'wikidata', of: 'Q600139', statement: 'P625', readAt: READ_AT });
    expect(fieldEvidence('metadata.imageCredit', aquaVirgo, READ_AT)?.statement).toBe('P18');
  });

  it('reads the item off the metadata where the source knows the place by another id', () => {
    const site = { sourceId: 5, externalId: 'osm-way-1', metadata: { wikidataQid: 'Q22647' } };
    expect(fieldEvidence('name', site, READ_AT))
      .toEqual({ door: 'wikidata', of: 'Q22647', statement: 'label', readAt: READ_AT });
  });

  it("names a field the World Heritage run took from UNESCO's dataset by the site and the dataset field", () => {
    const rome = {
      sourceId: UNESCO_SOURCE_ID,
      externalId: '91',
      metadata: {
        wikidataQid: 'Q180212',
        unesco: { id: '91', readAt: '2026-10-25T06:00:00Z', facts: ['name'], text: ['description', 'nameLocal'] },
      },
    };
    expect(fieldEvidence('description', rome, READ_AT))
      .toEqual({ door: 'unesco', of: '91', statement: 'short_description_en', readAt: '2026-10-25' });
    expect(fieldEvidence('nameLocal.fr', rome, READ_AT)?.statement).toBe('name_fr');
    // A field the dataset mark does not list was read from Wikidata.
    expect(fieldEvidence('imageUrl', rome, READ_AT))
      .toEqual({ door: 'wikidata', of: 'Q180212', statement: 'P18', readAt: READ_AT });
  });

  it('names an outline by the OpenStreetMap object it was drawn from', () => {
    const troy = {
      sourceId: 5,
      externalId: 'Q22647',
      metadata: { osm: { extentFrom: 'relation/17435522', readAt: '2026-09-15T06:20:00.000Z' } },
    };
    expect(fieldEvidence('boundary', troy, READ_AT))
      .toEqual({ door: 'openstreetmap', of: 'relation/17435522', statement: 'outline', readAt: '2026-09-15' });
  });

  it('says nothing where no statement or item is known', () => {
    expect(fieldEvidence('tags', { sourceId: 8, externalId: 'Q600139', metadata: null }, READ_AT)).toBeNull();
    expect(fieldEvidence('location', { sourceId: 3, externalId: 'not-an-item', metadata: null }, READ_AT)).toBeNull();
    expect(fieldEvidence('boundary', { sourceId: 5, externalId: 'Q22647', metadata: {} }, READ_AT)).toBeNull();
  });

  it('adds the evidence to each field it knows, and leaves the rest as they were', () => {
    const fields = [{ field: 'location' }, { field: 'tags' }];
    expect(withEvidence(fields, { sourceId: 8, externalId: 'Q600139', metadata: null }, READ_AT)).toEqual([
      { field: 'location', evidence: { door: 'wikidata', of: 'Q600139', statement: 'P625', readAt: READ_AT } },
      { field: 'tags' },
    ]);
  });
});
