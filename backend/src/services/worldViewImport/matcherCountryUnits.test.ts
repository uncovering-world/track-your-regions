import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockPoolQuery } = vi.hoisted(() => ({ mockPoolQuery: vi.fn() }));

vi.mock('../../db/index.js', () => ({ pool: { query: mockPoolQuery } }));

import { loadGADMData } from './matcherUtils.js';

const division = (id: number, name: string, parentId: number | null, level: number | null) =>
  ({ id, name, name_normalized: name.toLowerCase(), parent_id: parentId, provider_level: level });

describe('which divisions are countries', () => {
  beforeEach(() => mockPoolQuery.mockReset());

  it('reads the units their provider states at level 0, whatever lies under them', async () => {
    mockPoolQuery.mockResolvedValue({
      rows: [
        division(1, 'Belarus', null, 0),
        division(2, 'Minsk', 1, 1),
        division(3, 'Barysaw', 2, 2),
        division(4, 'Gibraltar', null, 0),
      ],
    });

    const gadm = await loadGADMData();

    // The mock answers with the column whatever is asked, so the question is held to name it.
    expect(mockPoolQuery.mock.calls[0][0]).toMatch(/provider_level/);

    // Minsk stands under a root, which is where a country stood under a continent.
    expect([...gadm.countryIds]).toEqual([1, 4]);
    expect(gadm.gadmCountries.has('minsk')).toBe(false);
    expect([...gadm.countryDescendants.get(1)!]).toEqual([1, 2, 3]);
  });

  it('reads the children of continents where no level is stated', async () => {
    mockPoolQuery.mockResolvedValue({
      rows: [division(1, 'Europe', null, null), division(2, 'Belarus', 1, null), division(3, 'Minsk', 2, null)],
    });

    expect([...(await loadGADMData()).countryIds]).toEqual([2]);
  });
});
