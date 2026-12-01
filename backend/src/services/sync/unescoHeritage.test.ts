import { describe, expect, it } from 'vitest';
import { withSixth } from './heritageWrites.js';
import { areaOf, heritageReadingOf } from './unescoHeritage.js';
import type { UnescoApiRecord } from './types.js';

const record = (overrides: Partial<UnescoApiRecord>): UnescoApiRecord => ({ id_no: '1', name_en: 'Site', category: 'Cultural', ...overrides });

describe("the run's reading of a site in UNESCO's dataset", () => {
  it('reads the criteria as whc001 gives them, (vi) left out as the dataset leaves it', () => {
    // Seville's Cathedral, Alcázar and Archivo de Indias: the List gives
    // (i)(ii)(iii)(vi); whc001 gives (i)(ii)(iii), and the run writes the source.
    expect(heritageReadingOf(record({ id_no: '383', criteria_txt: '(i)(ii)(iii)', date_inscribed: '1987' }), false, null).criteria)
      .toEqual(['(i)', '(ii)', '(iii)']);
    // Auschwitz Birkenau, inscribed under (vi) alone, reads none.
    expect(heritageReadingOf(record({ id_no: '31' }), false, null).criteria).toBeNull();
  });

  it('reads an area of 0 as none', () => {
    // The Struve Geodetic Arc, 0.0 in whc001.
    expect(areaOf(0)).toBeNull();
    expect(areaOf('821.748')).toBeCloseTo(821.748, 5);
    // The Rietveld Schröder House, 75 m², which two places would make 100.
    expect(areaOf(0.0075)).toBeCloseTo(0.0075, 6);
  });

  it('opens the listing in the year of inscription and the stay in the year of its danger listing', () => {
    // The Ancient City of Aleppo, inscribed 1986, "Y 2013".
    const aleppo = heritageReadingOf(record({ id_no: '21', date_inscribed: '1986', danger_list: 'Y 2013' }), true, null);
    expect(aleppo.listing).toMatchObject({ from: { year: 1986 }, ended: false });
    expect(aleppo.openStay).toMatchObject({ from: { year: 2013 }, ended: false });
    expect(heritageReadingOf(record({ date_inscribed: '1996' }), false, null).openStay).toBeNull();
  });
});

describe('criterion (vi), which the dataset never carries', () => {
  it('adds (vi) where the site\'s own items state it and agree on the other nine', () => {
    // The Hiroshima Peace Memorial (775), inscribed under (vi) alone, which the dataset gives no criterion.
    expect(withSixth(null, ['(vi)'])).toEqual(['(vi)']);
    // Seville's Cathedral, Alcázar and Archivo de Indias (383).
    expect(withSixth(['(i)', '(ii)', '(iii)'], ['(i)', '(ii)', '(iii)', '(vi)'])).toEqual(['(i)', '(ii)', '(iii)', '(vi)']);
    // The Bamiyan Valley (208), read through its renumbered reference 208rev.
    expect(withSixth(['(i)', '(ii)', '(iii)', '(iv)'], ['(i)', '(ii)', '(iii)', '(iv)', '(vi)'])).toEqual(['(i)', '(ii)', '(iii)', '(iv)', '(vi)']);
  });

  it('takes no (vi) from items that disagree on the other nine: Hopewell Ceremonial Earthworks (1689)', () => {
    // Wikidata holds (iii)(vi), the nomination's; the Committee inscribed (i)(iii).
    expect(withSixth(['(i)', '(iii)'], ['(iii)', '(vi)'])).toEqual(['(i)', '(iii)']);
  });

  it('keeps the dataset\'s criteria where Wikidata states no (vi), or nothing', () => {
    expect(withSixth(['(i)', '(ii)', '(iv)'], ['(i)', '(ii)', '(iv)'])).toEqual(['(i)', '(ii)', '(iv)']);
    expect(withSixth(['(iii)', '(iv)'], null)).toEqual(['(iii)', '(iv)']);
    expect(withSixth(null, null)).toBeNull();
  });

  it('reads the site with the (vi) its items state', () => {
    const seville = heritageReadingOf(record({ id_no: '383', criteria_txt: '(i)(ii)(iii)', date_inscribed: '1987' }), false, null, ['(i)', '(ii)', '(iii)', '(vi)']);
    expect(seville.criteria).toEqual(['(i)', '(ii)', '(iii)', '(vi)']);
  });
});
