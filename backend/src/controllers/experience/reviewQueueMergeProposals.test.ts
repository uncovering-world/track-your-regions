/**
 * The near-places card's items carry their label and description from the
 * local Wikidata subset (#1970), on Babylon: the World Heritage site resolves
 * to the item of its listing, Q100329356, the Archaeology row to the ancient
 * city's, Q5684, and only the descriptions tell the two apart. Every place of
 * the group is read alike (#2829), and so is the item a pair one item
 * proposes shares (#2126).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn() } }));
vi.mock('../../services/sync/subset/entities.js', () => ({ termsOf: vi.fn() }));

import { pool } from '../../db/index.js';
import { termsOf } from '../../services/sync/subset/entities.js';
import { queryMergeProposals } from './reviewQueueMergeProposals.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedTerms = termsOf as unknown as ReturnType<typeof vi.fn>;

describe("the near-places card reads its items' terms", () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedTerms.mockReset();
  });

  it("gives each place's item its label and description, and null where the subset has none", async () => {
    mockedQuery.mockResolvedValueOnce({
      rows: [{ id: 183, merge_group: {
        places: [
          { id: 183, wikidataItem: 'Q100329356' },
          { id: 14711, wikidataItem: 'Q5684' },
          { id: 14800, wikidataItem: null },
        ],
        pairs: [{ proposalId: 37, sharedItem: null }, { proposalId: 52, sharedItem: { item: 'Q5684' } }],
        spreadM: 64,
      } }],
    });
    mockedTerms.mockResolvedValueOnce(new Map([
      ['Q5684', { label: 'Babylon', description: 'capital city of Babylonia and an archaeological site in modern-day Iraq' }],
    ]));
    const result = await queryMergeProposals([183]);
    // Each item asked once, whichever place or pair carries it.
    expect(mockedTerms).toHaveBeenCalledWith(['Q100329356', 'Q5684']);
    expect(result.rows[0].merge_group).toEqual({
      places: [
        { id: 183, wikidataItem: 'Q100329356', wikidataLabel: null, wikidataDescription: null },
        {
          id: 14711, wikidataItem: 'Q5684', wikidataLabel: 'Babylon',
          wikidataDescription: 'capital city of Babylonia and an archaeological site in modern-day Iraq',
        },
        { id: 14800, wikidataItem: null, wikidataLabel: null, wikidataDescription: null },
      ],
      pairs: [
        { proposalId: 37, sharedItem: null },
        {
          proposalId: 52,
          sharedItem: { item: 'Q5684', label: 'Babylon', description: 'capital city of Babylonia and an archaeological site in modern-day Iraq' },
        },
      ],
      spreadM: 64,
    });
  });
});
