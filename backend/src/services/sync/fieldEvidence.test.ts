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

  it("names a marker's own object and tag for each field its run writes (ADR-0277)", () => {
    const plaque = {
      sourceId: 14, externalId: 'node/12853567920',
      metadata: { markerObject: { object: 'node/12853567920', readAt: '2026-12-14T00:00:00.000Z' } },
    };
    expect(fieldEvidence('metadata.inscription', plaque, READ_AT))
      .toEqual({ door: 'openstreetmap', of: 'node/12853567920', statement: 'inscription', readAt: '2026-12-14' });
    expect(fieldEvidence('location', plaque, READ_AT)?.statement).toBe('geometry');
    expect(fieldEvidence('imageUrl', plaque, READ_AT)?.statement).toBe('wikimedia_commons or image');
    expect(fieldEvidence('tags', plaque, READ_AT)).toBeNull();
    expect(fieldEvidence('name', { ...plaque, metadata: null }, READ_AT)).toBeNull();
  });

  it("vouches for no tag where a photo says whose life a marker without words marks (ADR-0294)", () => {
    const board = {
      sourceId: 14, externalId: 'node/671785382',
      metadata: { markerObject: { object: 'node/671785382', readAt: '2026-12-14T00:00:00.000Z', photo: 'Schild Einstein.JPG' } },
      ruleReads: { photo: 'Schild Einstein.JPG' },
    };
    for (const field of ['name', 'type', 'imageUrl', 'metadata.imageCredit']) expect(fieldEvidence(field, board, READ_AT)).toBeNull();
    expect(fieldEvidence('location', board, READ_AT)?.statement).toBe('geometry');
  });

  it("names the marker's own tag for its picture where the photo says only what happened there", () => {
    const board = {
      sourceId: 14, externalId: 'node/671785382',
      metadata: { markerObject: { object: 'node/671785382', readAt: '2026-12-14T00:00:00.000Z', photo: 'Schild Einstein.JPG' } },
    };
    for (const field of ['imageUrl', 'metadata.imageCredit']) expect(fieldEvidence(field, board, READ_AT)?.statement).toBe('wikimedia_commons or image');
    expect(fieldEvidence('name', board, READ_AT)).toBeNull();
  });

  it('says of no source that it named the photo of Commons a run gave a house (#3463)', () => {
    const house = { sourceId: 15, externalId: 'Q990033491', metadata: { wikidataQid: 'Q990033491' } };
    for (const field of ['imageUrl', 'metadata.imageCredit']) {
      expect(fieldEvidence(field, house, READ_AT)?.statement).toBe('P18');
      expect(fieldEvidence(field, { ...house, ruleReads: { photo: 'Bruton Street.jpg' } }, READ_AT)).toBeNull();
    }
    expect(fieldEvidence('name', { ...house, ruleReads: { photo: 'Bruton Street.jpg' } }, READ_AT)?.statement).toBe('label');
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

  it("names a site's picture and article by the item the World Heritage run read them off (#2695)", () => {
    // The Maison Carrée's picture is read off Q677659, which its UNESCO record does not hold.
    const nimes = {
      sourceId: UNESCO_SOURCE_ID,
      externalId: '1569',
      metadata: { unesco: { id: '1569', readAt: '2026-12-05T06:00:00Z', facts: ['name'], text: [] } },
      readFrom: {
        imageUrl: { of: 'Q677659', statement: 'P18' },
        'metadata.wikipediaUrl': { of: 'Q677659', statement: 'sitelink' },
      },
    };
    expect(fieldEvidence('imageUrl', nimes, READ_AT))
      .toEqual({ door: 'wikidata', of: 'Q677659', statement: 'P18', readAt: READ_AT });
    expect(fieldEvidence('metadata.wikipediaUrl', nimes, READ_AT)?.of).toBe('Q677659');
    // What the run took from the dataset is still the dataset's.
    expect(fieldEvidence('name', nimes, READ_AT)?.door).toBe('unesco');
    // A value offered back from an earlier run's reading keeps that reading's day.
    const offeredBack = { ...nimes, readFrom: { imageUrl: { of: 'Q677659', statement: 'P18', readAt: '2026-12-05' } } };
    expect(fieldEvidence('imageUrl', offeredBack, READ_AT)?.readAt).toBe('2026-12-05');
  });

  it("names a change of the record's item by that item, and a use's end by the ends it reads (#2695)", () => {
    // Piazza del Duomo's Places of worship record is Q1754247.
    const pisa = { sourceId: 4, externalId: 'Q1754247', metadata: null };
    expect(fieldEvidence('metadata.wikidataQid', pisa, READ_AT))
      .toEqual({ door: 'wikidata', of: 'Q1754247', statement: 'item', readAt: READ_AT });
    expect(fieldEvidence('used', { sourceId: 5, externalId: 'Q808809', metadata: null }, READ_AT)?.statement)
      .toBe('P576 and P3999 and P582');
  });

  it('names the record a cleared value was read off, where the field has no statement of its own (#2695)', () => {
    // Beijing Central Axis: the World Heritage run's record holds no subtitle.
    const beijing = {
      sourceId: UNESCO_SOURCE_ID,
      externalId: '1714',
      metadata: { unesco: { id: '1714', readAt: '2026-12-01T06:00:00Z', facts: ['name'], text: [] } },
    };
    expect(withEvidence([{ field: 'subtitle', new: null }], beijing, READ_AT)).toEqual([
      { field: 'subtitle', new: null, evidence: { door: 'unesco', of: '1714', statement: 'id_no', readAt: '2026-12-01' } },
    ]);
    expect(withEvidence([{ field: 'tags', new: null }], { sourceId: 8, externalId: 'Q600139', metadata: null }, READ_AT))
      .toEqual([{ field: 'tags', new: null, evidence: { door: 'wikidata', of: 'Q600139', statement: 'item', readAt: READ_AT } }]);
    // A value proposed, not cleared, with no statement known, carries none.
    expect(withEvidence([{ field: 'tags', new: ['x'] }], { sourceId: 8, externalId: 'Q600139', metadata: null }, READ_AT))
      .toEqual([{ field: 'tags', new: ['x'] }]);
  });
});
