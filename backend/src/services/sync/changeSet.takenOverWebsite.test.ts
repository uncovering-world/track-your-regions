import { describe, expect, it } from 'vitest';
import { computeChangeSet, type ExperienceSnapshot } from './changeSet.js';
import { tidiedParams } from './upsertParamsTidy.js';

/**
 * A website on a domain a stranger has taken leaves the place without a curator
 * (#3542): the African Renaissance Monument's `monuraf.net`, a gambling site,
 * which Wikidata still states as its official one.
 */

const HELD = true;
const FIELD = 'metadata.website';
const TAKEN = 'https://monuraf.net';
const OWN = 'https://example.org/monument';

const monument = (website?: string | null): ExperienceSnapshot => ({
  name: 'African Renaissance Monument', nameLocal: {}, subtitle: null, description: null, type: 'monument', tags: [],
  lon: -17.4947, lat: 14.7221, imageUrl: null,
  metadata: { wikidataQid: 'Q470763', ...(website === undefined ? {} : { website }) },
});

describe('a website on a domain a stranger has taken (#3542)', () => {
  it('goes, or gives way to another, on a held row, and says why', () => {
    for (const next of [undefined, null, OWN]) {
      const result = computeChangeSet(monument(TAKEN), monument(next), [], HELD);
      expect(result.heldFields).toEqual([]);
      expect(result.changedFields.map(f => [f.field, f.held, f.passedTheGate])).toEqual([[FIELD, false, 'taken-over-website']]);
    }
  });

  it("leaves a curator's website, and holds the loss of any other", () => {
    const claimed = computeChangeSet(monument(TAKEN), monument(null), [FIELD], HELD);
    expect(claimed.changedFields).toEqual([]);
    expect(claimed.curatedConflicts.map(f => f.field)).toEqual([FIELD]);
    expect(computeChangeSet(monument(OWN), monument(null), [], HELD).heldFields.map(f => f.field)).toEqual([FIELD]);
  });

  it('is never offered by a run, whichever source states it', () => {
    const offer = (website: string) => tidiedParams({
      sourceId: 6, externalId: 'Q470763', ...monument(website), lon: -17.4947, lat: 14.7221,
    } as Parameters<typeof tidiedParams>[0]).metadata;
    expect(offer(TAKEN)).toEqual({ wikidataQid: 'Q470763' });
    expect(offer(OWN)).toEqual({ wikidataQid: 'Q470763', website: OWN });
  });
});
