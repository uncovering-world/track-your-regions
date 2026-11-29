import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The day a missing World Heritage card offers as the end of its listing
 * (#2648), with the label of the Wikidata item that states it, which the card
 * names its link by. Liverpool – Maritime Mercantile City (1150): Wikidata's
 * Q2021552 states its designation ended on 21 July 2021.
 */

vi.mock('../../services/sync/heritageStatements.js', () => ({ listingEndsOf: vi.fn() }));
vi.mock('../../services/sync/subset/entities.js', () => ({ termsOf: vi.fn() }));

import { listingEndsOf } from '../../services/sync/heritageStatements.js';
import { termsOf } from '../../services/sync/subset/entities.js';
import { keptListingSiteSql, withListingEndOffers } from './reviewQueueListingEnds.js';

const ends = vi.mocked(listingEndsOf);
const terms = vi.mocked(termsOf);
const LIVERPOOL_END = { year: 2021, month: 7, day: 21, item: 'Q2021552' };

beforeEach(() => {
  ends.mockReset().mockResolvedValue(new Map([['1150', LIVERPOOL_END]]));
  terms.mockReset().mockResolvedValue(new Map([['Q2021552', { label: 'Liverpool – Maritime Mercantile City', description: null }]]));
});

describe('the listing end a missing card offers', () => {
  it('offers Wikidata\'s day with the label of the item that states it', async () => {
    const [row] = await withListingEndOffers([{ id: 9741, kept_listing_site: '1150' }]);
    expect(row).toEqual({ id: 9741, listing_end_offer: { wikidata: { ...LIVERPOOL_END, label: 'Liverpool – Maritime Mercantile City' } } });
    expect(terms).toHaveBeenCalledWith(['Q2021552']);
  });

  it('offers no day where Wikidata states none, and asks nothing of a place with no listed World Heritage membership', async () => {
    const rows = await withListingEndOffers([{ id: 1, kept_listing_site: '1156' }, { id: 2, kept_listing_site: null }]);
    expect(rows).toEqual([{ id: 1, listing_end_offer: { wikidata: null } }, { id: 2 }]);
  });

  it('offers the day with no label where the subset holds no label, and none where the subset cannot be read', async () => {
    terms.mockRejectedValueOnce(new Error('no subset'));
    expect((await withListingEndOffers([{ id: 9741, kept_listing_site: '1150' }]))[0])
      .toEqual({ id: 9741, listing_end_offer: { wikidata: { ...LIVERPOOL_END, label: null } } });
    ends.mockRejectedValueOnce(new Error('no subset'));
    expect((await withListingEndOffers([{ id: 9741, kept_listing_site: '1150' }]))[0])
      .toEqual({ id: 9741, listing_end_offer: { wikidata: null } });
  });
});

describe('the place a missing World Heritage card asks about', () => {
  it('asks only of a place that holds no other kind, since the place card answers every membership', () => {
    expect(keptListingSiteSql('e')).toMatch(/NOT EXISTS \(SELECT 1 FROM source_records o\s+WHERE o\.experience_id = k\.experience_id AND o\.kind_id IS NOT NULL AND o\.id <> k\.id\)/);
  });
});
