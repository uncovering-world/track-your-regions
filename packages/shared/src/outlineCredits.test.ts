import { describe, expect, it } from 'vitest';
import { commonsDataPage, commonsOutlineCredit, OUTLINE_LICENCES, outlineLicence } from './outlineCredits.js';

describe('an outline from Commons', () => {
  it.each([
    ['CC0-1.0', 'CC0'], ['CC-BY-SA-4.0', 'CC BY-SA 4.0'], ['CC-BY-4.0+', 'CC BY 4.0'], ['ODbL-1.0', 'ODbL 1.0'], ['dl-de-by-2.0', 'DL-DE BY 2.0'],
  ])('is credited under %s as %s', (code, label) => {
    expect(outlineLicence(code)?.label).toBe(label);
  });

  it.each(['CC-BY-NC-4.0', 'CC-BY-ND-4.0', '', 'constructor', 'CC-BY-SA-4.0++', 'cc-by-4.0'])('is not taken under %j', (code) => {
    expect(outlineLicence(code)).toBeNull();
  });

  it('names its licence by a page of the licence', () => {
    for (const licence of Object.values(OUTLINE_LICENCES)) expect(licence.page).toMatch(/^https:\/\//);
  });

  it('is credited by its page and its licence', () => {
    expect(commonsDataPage('Data:Ayutthaya old town.map')).toBe('https://commons.wikimedia.org/wiki/Data:Ayutthaya_old_town.map');
    expect(commonsDataPage('Data:Is it?.map')).toBe('https://commons.wikimedia.org/wiki/Data:Is_it%3F.map');
    expect(commonsOutlineCredit({ file: 'Data:Ayutthaya.map', licence: 'CC-BY-SA-4.0' }))
      .toBe('Wikimedia Commons, Data:Ayutthaya.map, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/Data:Ayutthaya.map');
  });
});
