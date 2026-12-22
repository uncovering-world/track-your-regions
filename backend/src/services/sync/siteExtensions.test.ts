/**
 * When each part of an extended World Heritage site joined (#2662): the committed file, whose
 * lines this spec alone stands behind, and how a run reads a list's line off it.
 */

import { describe, expect, it } from 'vitest';
import { componentText } from './componentNames.js';
import { startOfNewLine } from './componentListingStarts.js';
import { extensionsOf, latestExtension, readSiteExtensions, startOfLine } from './siteExtensions.js';

const sites = readSiteExtensions();
const at = (ref: string, name: string, lon = 0, lat = 0) => ({ ref, name, lon, lat });

describe('the committed file of extended sites', () => {
  it('holds each part once in its site', () => {
    expect(sites.size).toBe(67);
    const twice = [...sites.values()].flatMap(site => {
      const keys = [...site.original, ...site.added.flatMap(({ parts }) => parts), ...site.undated]
        .map(part => `${part.ref} ${part.name} ${part.lat ?? ''}`);
      return keys.filter((key, i) => keys.indexOf(key) !== i);
    });
    expect(twice).toEqual([]);
  });

  it('dates the Moravian settlements, Gaudí\'s works and the northern routes to Santiago', () => {
    expect(startOfLine(sites.get('1468'), at('1468bis-001', 'Christiansfeld'))).toBe('with-site');
    expect(startOfLine(sites.get('320'), at('320-004', ' Casa  Vicens'))).toBe(2005);
    expect(startOfLine(sites.get('669'), at('669bis-002', 'Chemin de la Côte'))).toBe(2015);
    expect(startOfLine(sites.get('147'), at('147quater-002', 'Field Island'))).toBe('not-known');
  });

  it('finds a line whose name the run mends, though the file holds it as the list gives it', () => {
    const kamchatka = sites.get('765');
    expect(startOfLine(kamchatka, at('765bis-005', 'Southern Kamchatka Regional Nature Park (two parcels)'))).toBe('with-site');
    expect(startOfLine(kamchatka, at('765bis-006', componentText('"Kluchevskoy" Regional Nature Park"')))).toBe(2001);
    for (const site of sites.values()) {
      for (const part of [...site.original, ...site.added.flatMap(({ parts }) => parts), ...site.undated]) {
        const line = { ref: part.ref, name: componentText(part.name), lon: part.lon ?? 0, lat: part.lat ?? 0 };
        expect(startOfLine(site, line), `${part.ref} ${part.name}`).toBeDefined();
      }
    }
  });

  it('tells two parts of one reference and one name apart by where they stand', () => {
    const name = 'Koutammakou, the Land of the Batammariba';
    expect(startOfLine(sites.get('1140'), at('1140bis-001', name, 1.0589, 10.3915))).toBe(2023);
    expect(startOfLine(sites.get('1140'), at('1140bis-001', name, 1.1333, 10.0667))).toBe('with-site');
  });

  it('says nothing of a line renumbered or renamed since the file was made, or of another site', () => {
    expect(startOfLine(sites.get('320'), at('320bis-004', 'Casa Vicens'))).toBeUndefined();
    expect(startOfLine(sites.get('320'), at('320-004', 'Casa Batlló'))).toBeUndefined();
    expect(startOfLine(undefined, at('274-001', 'Machu Picchu'))).toBeUndefined();
  });

  it('refuses a file by every line that is wrong', () => {
    const line = { site: '1', name: 'A', inscribed: 1990, original: [], added: [], undated: [], sources: ['https://en.wikipedia.org/wiki/A'] };
    const early = { ...line, site: '2', added: [{ year: 1990, parts: [{ ref: '2-001', name: 'B' }] }] };
    expect(() => extensionsOf(['{', JSON.stringify(line), JSON.stringify(line), JSON.stringify(early)].join('\n')))
      .toThrow(/line 1: is not JSON \| line 3: site 1 stands twice \| line 4: adds a part no later than the inscription/);
  });
});

describe('what a run says of a line no source dates', () => {
  it('reads the latest decision off the dataset\'s years', () => {
    expect(latestExtension({ date_inscribed: '1993', secondary_dates: '1993, 2015' }, 2026)).toEqual({ year: 2015, recent: false });
    expect(latestExtension({ date_inscribed: '2021', secondary_dates: '2021, 2026' }, 2026)).toEqual({ year: 2026, recent: true });
    expect(latestExtension({ date_inscribed: '1983', secondary_dates: '1983' }, 2026)).toBeNull();
    expect(latestExtension({ date_inscribed: '1983', secondary_dates: null }, 2026)).toBeNull();
    expect(latestExtension({ date_inscribed: '1983' }, 2026)).toBeUndefined();
  });

  it('dates a line new in a held list by a decision just taken, and nothing else', () => {
    const recent = { year: 2027, recent: true };
    expect(startOfNewLine(recent, { held: true, loses: false })).toBe(2027);
    expect(startOfNewLine(recent, { held: false, loses: false })).toBe('not-known');
    expect(startOfNewLine(recent, { held: true, loses: true })).toBe('not-known');
    expect(startOfNewLine({ year: 2015, recent: false }, { held: true, loses: false })).toBe('not-known');
    expect(startOfNewLine(null, { held: true, loses: false })).toBe('with-site');
  });
});
