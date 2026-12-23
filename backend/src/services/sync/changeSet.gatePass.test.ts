import { describe, expect, it } from 'vitest';
import { computeChangeSet, keptByTheGate, metadataPassesTheGate, type ExperienceSnapshot } from './changeSet.js';

/** The metadata keys a held place keeps of its own when a run brings `after`, its picture the same. */
function keptKeys(before: Record<string, unknown>, after: Record<string, unknown>, claims: string[] = []): string[] {
  const place = (metadata: Record<string, unknown>): ExperienceSnapshot => ({
    name: 'Ajanta Caves', nameLocal: {}, subtitle: null, description: null, type: null, tags: [], lon: 75.7, lat: 20.55, imageUrl: null, metadata,
  });
  return keptByTheGate(computeChangeSet(place(before), place(after), claims, true), claims, before, null).metadataKeys;
}

/** Which metadata rewrites pass the gate unasked (#1353), on the rows the queue held on 2026-10-10. */
describe('a metadata rewrite a visitor would not notice', () => {
  const credit = (author: string, license = 'CC BY-SA 2.5') => ({ author, license });

  it('passes a credit re-read for the same picture under the same licence', () => {
    expect(metadataPassesTheGate(
      'imageCredit', credit('No machine-readable author provided. Ansgar Walk'), credit('Ansgar Walk'), true,
    )).toBe('same-file-credit');
  });

  it('holds a credit beside another picture, or under another licence', () => {
    expect(metadataPassesTheGate('imageCredit', credit('A'), credit('B'), false)).toBeNull();
    expect(metadataPassesTheGate('imageCredit', credit('A'), credit('A', 'CC BY-SA 4.0'), true)).toBeNull();
    // No licence on either side is no licence kept.
    expect(metadataPassesTheGate('imageCredit', { author: 'A' }, { author: 'B' }, true)).toBeNull();
  });

  // Stonehenge shows `Stonehenge Total.jpg` with no credit, and Archaeology and
  // Public art both bring the file's credit: Stefan Kühn (#1966).
  it('passes the credit of the picture the place shows where it holds none', () => {
    const kuhn = credit('Stefan Kühn', 'CC BY-SA 3.0');
    expect(metadataPassesTheGate('imageCredit', null, kuhn, true)).toBe('same-file-credit');
    expect(metadataPassesTheGate('imageCredit', undefined, kuhn, true)).toBe('same-file-credit');
    const page = { author: null, license: null, licenseUrl: null, detailsUrl: 'https://commons.wikimedia.org/wiki/File:Stonehenge.jpg', attributionRequired: true };
    expect(metadataPassesTheGate('imageCredit', page, kuhn, true)).toBe('same-file-credit');
    expect(metadataPassesTheGate('imageCredit', { ...page, author: 'Somebody' }, kuhn, true)).toBeNull();
    // Before the author is read, its page (ADR-0303): never in place of a credit, nor beside another picture.
    expect(metadataPassesTheGate('imageCredit', null, page, true)).toBe('same-file-credit');
    expect(metadataPassesTheGate('imageCredit', undefined, page, true)).toBe('same-file-credit');
    expect(metadataPassesTheGate('imageCredit', kuhn, page, true)).toBeNull();
    expect(metadataPassesTheGate('imageCredit', null, page, false)).toBeNull();
    expect(keptKeys({ unescoUrl: 'https://whc.unesco.org/en/list/373' }, { unescoUrl: 'https://whc.unesco.org/en/list/373', imageCredit: kuhn }))
      .toEqual([]);
  });

  it('holds a first credit beside another picture, one naming no licence, and one a curator owns', () => {
    expect(metadataPassesTheGate('imageCredit', null, credit('A'), false)).toBeNull();
    expect(metadataPassesTheGate('imageCredit', null, { author: 'A' }, true)).toBeNull();
    expect(metadataPassesTheGate('imageCredit', null, { author: 'A', license: '' }, true)).toBeNull();
    expect(keptKeys({}, { imageCredit: credit('A') }, ['image_url'])).toEqual(['imageCredit']);
  });

  it('re-measures no metadata key: an article\'s editions are a count, and a different statement', () => {
    // Passed all the same, as a field no reader is shown (#1834), never as re-measured;
    // the one measurement a run re-takes, a site's area, is its inscription's (heritageWrites.ts).
    expect(metadataPassesTheGate('sitelinksCount', 40, 400, true)).toBe('unseen');
    expect(metadataPassesTheGate('sitelinksCount', 40, 41, true)).toBe('unseen');
  });
});

describe("the Wikidata item a place holds none of (#1794)", () => {
  // Ajanta Caves: the UNESCO run made the place and writes no item, and Places of
  // worship and Archaeology both know it as Q184427.
  it('passes the item arriving where the place holds none', () => {
    expect(metadataPassesTheGate('wikidataQid', undefined, 'Q184427', true)).toBe('own-item');
    expect(metadataPassesTheGate('wikidataQid', null, 'Q184427', false)).toBe('own-item');
    expect(keptKeys({ unescoUrl: 'https://whc.unesco.org/en/list/242' }, { unescoUrl: 'https://whc.unesco.org/en/list/242', wikidataQid: 'Q184427' }))
      .toEqual([]);
  });

  it('holds an item replaced by another, and anything that is not an item', () => {
    expect(metadataPassesTheGate('wikidataQid', 'Q184427', 'Q1', true)).toBeNull();
    expect(metadataPassesTheGate('wikidataQid', 'Q184427', undefined, true)).toBeNull();
    expect(metadataPassesTheGate('wikidataQid', undefined, 'Ajanta Caves', true)).toBeNull();
    expect(metadataPassesTheGate('wikidataQid', undefined, 'Q0', true)).toBeNull();
  });
});

describe('a credit beside a picture a curator owns (#1353)', () => {
  it('never passes: the credit is the claim\'s', () => {
    const before = { imageCredit: { author: 'A', license: 'CC BY 4.0' } };
    const incoming = { imageCredit: { author: 'B', license: 'CC BY 4.0' } };
    expect(keptKeys(before, incoming)).toEqual([]);
    expect(keptKeys(before, incoming, ['image_url'])).toEqual(['imageCredit']);
  });
});

describe('a key a curator cleared and still claims (#488)', () => {
  it('is kept against a run that names none, which is no difference', () => {
    expect(keptKeys({ website: null }, {}, ['metadata.website'])).toEqual(['website']);
  });
});

describe('a field no reader is shown (#1834)', () => {
  it('passes every rewrite of an unseen key, an appearing value and one sent as null included', () => {
    expect(metadataPassesTheGate('sitelinksCount', 40, 41, true)).toBe('unseen');
    expect(metadataPassesTheGate('sitelinksCount', undefined, 41, true)).toBe('unseen');
    expect(metadataPassesTheGate('sitelinksCount', 41, null, true)).toBe('unseen');
  });

  it('holds a key the incoming record lacks, which the held row would not take', () => {
    expect(metadataPassesTheGate('sitelinksCount', 40, undefined, true)).toBeNull();
  });

  it('holds a key a reader is shown, and a key with no mark', () => {
    expect(metadataPassesTheGate('website', 'https://a.example', 'https://b.example', true)).toBeNull();
    expect(metadataPassesTheGate('wikipediaUrl', 'https://en.wikipedia.org/wiki/A', null, true)).toBeNull();
    expect(metadataPassesTheGate('neverMarked', 1, 2, true)).toBeNull();
  });

  it('holds another Wikidata item, which no reader is shown either: the row may describe another object', () => {
    expect(metadataPassesTheGate('wikidataQid', 'Q184427', 'Q1', true)).toBeNull();
  });
});
