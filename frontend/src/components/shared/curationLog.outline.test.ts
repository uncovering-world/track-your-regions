/** What an object's History says of a curator's word on its outline (ADR-0354). */

import { describe, expect, it } from 'vitest';
import { formatLogDetails } from './curationLog';

describe("a curator's word on an outline (#2471)", () => {
  const said = (action: 'outline_replaced' | 'outline_removed' | 'outline_handed_back', details: Record<string, unknown>) =>
    formatLogDetails({ id: 1, action, details: { placeId: 16914, ...details }, curator_id: 1, kind_id: null, created_at: '2026-12-30T09:12:00Z' } as never);

  it('says what was shown and what is shown now', () => {
    expect(said('outline_replaced', { was: ['way/1155256213'], shows: ['relation/94710001'], object: 'relation/94710001', name: 'Al-Hirah' }))
      .toBe('way/1155256213 → Al-Hirah, relation/94710001');
    expect(said('outline_replaced', { shows: ['Data:Al-Hirah.map'], object: 'Data:Al-Hirah.map', name: null, licence: 'CC-BY-SA-4.0' }))
      .toBe('none → Data:Al-Hirah.map, CC-BY-SA-4.0');
    expect(said('outline_removed', { was: ['way/1155256213'] })).toBe('way/1155256213 → none');
    expect(said('outline_removed', { was: ['way/1155256213'], wasCalled: ['Ruins of Al-Hirah Kingdom'] }))
      .toBe('Ruins of Al-Hirah Kingdom, way/1155256213 → none');
    expect(said('outline_removed', { was: ['way/1', 'way/2', 'way/3', 'way/4', 'way/5'], wasCalled: ['an unnamed wall', null, null, null, null] }))
      .toBe('an unnamed wall, way/1; way/2; way/3 and 2 more → none');
    expect(said('outline_handed_back', { was: ['relation/94710001'], shows: ['way/1155256213'] })).toBe('relation/94710001 → way/1155256213');
  });

  it("names the part first, in the history of the site it is said under", () => {
    expect(said('outline_removed', { placeName: 'Villa dei Misteri', was: ['way/7'] })).toBe('Villa dei Misteri: way/7 → none');
  });
});
